use serde_json::Value;
use std::{io, path::Path};

#[cfg(any(windows, target_os = "linux"))]
fn matches_start(record: &Value, started_at: u64) -> bool {
    record["startedAt"].as_u64().is_some_and(|registered| {
        started_at >= registered.saturating_sub(120_000)
            && started_at <= registered.saturating_add(5_000)
    })
}

#[cfg(windows)]
mod platform {
    use super::*;
    use std::{
        ffi::OsString,
        io::Write,
        os::windows::{
            ffi::OsStringExt,
            io::{AsRawHandle, BorrowedHandle, FromRawHandle, OwnedHandle},
            process::CommandExt,
        },
        path::PathBuf,
        process::{Child, Command, Stdio},
        ptr, thread,
        time::{Duration, Instant},
    };
    use windows_sys::Win32::{
        Foundation::{
            DUPLICATE_SAME_ACCESS, DuplicateHandle, FILETIME, HANDLE, WAIT_OBJECT_0, WAIT_TIMEOUT,
        },
        System::Threading::{
            CREATE_NO_WINDOW, GetCurrentProcess, GetProcessId, GetProcessTimes, OpenProcess,
            PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE, PROCESS_TERMINATE,
            QueryFullProcessImageNameW, TerminateProcess, WaitForSingleObject,
        },
    };

    const FILETIME_EPOCH_MS: u64 = 11_644_473_600_000;
    const CONSOLE_HELPER: &str = "--claude-console-helper";
    const CONSOLE_TIMEOUT: Duration = Duration::from_secs(10);

    pub struct Process(OwnedHandle);

    impl Process {
        pub fn from_child(child: &dyn portable_pty::Child) -> io::Result<Self> {
            let raw = child.as_raw_handle().ok_or(io::ErrorKind::NotFound)?;
            // The child owns the original handle for the duration of this duplication.
            let handle = unsafe { BorrowedHandle::borrow_raw(raw) }.try_clone_to_owned()?;
            Ok(Self(handle))
        }

        pub fn confirm(pid: u32, record: &Value, executable: &Path) -> Option<Self> {
            // Keep the same handle from identity checks through termination and exit.
            let raw = unsafe {
                OpenProcess(
                    PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SYNCHRONIZE | PROCESS_TERMINATE,
                    0,
                    pid,
                )
            };
            if raw.is_null() {
                return None;
            }
            let process = Self(unsafe { OwnedHandle::from_raw_handle(raw) });
            let started = process.started()?;
            let same_start = match record["procStart"].as_str() {
                Some(exact) => exact.parse::<u64>().ok() == Some(started),
                None => matches_start(record, (started / 10_000).checked_sub(FILETIME_EPOCH_MS)?),
            };
            let mut image = vec![0u16; 32_768];
            let mut len = image.len() as u32;
            let queried =
                unsafe { QueryFullProcessImageNameW(raw, 0, image.as_mut_ptr(), &mut len) };
            if !same_start || queried == 0 || process.exited(0).ok()? {
                return None;
            }
            let image = PathBuf::from(OsString::from_wide(&image[..len as usize]));
            let expected = executable.canonicalize().ok()?;
            (image.canonicalize().ok()? == expected).then_some(process)
        }

        fn started(&self) -> Option<u64> {
            let mut creation = FILETIME::default();
            let mut exit = FILETIME::default();
            let mut kernel = FILETIME::default();
            let mut user = FILETIME::default();
            let ok = unsafe {
                GetProcessTimes(
                    self.0.as_raw_handle(),
                    &mut creation,
                    &mut exit,
                    &mut kernel,
                    &mut user,
                )
            };
            (ok != 0).then_some(
                (u64::from(creation.dwHighDateTime) << 32) | u64::from(creation.dwLowDateTime),
            )
        }

        fn exited(&self, timeout_ms: u32) -> io::Result<bool> {
            match unsafe { WaitForSingleObject(self.0.as_raw_handle(), timeout_ms) } {
                WAIT_OBJECT_0 => Ok(true),
                WAIT_TIMEOUT => Ok(false),
                _ => Err(io::Error::last_os_error()),
            }
        }

        pub fn stop(&self, _takeover: bool) -> io::Result<()> {
            let stopped = unsafe { TerminateProcess(self.0.as_raw_handle(), 1) };
            if stopped == 0 {
                let error = io::Error::last_os_error();
                if !self.exited(0)? {
                    return Err(error);
                }
            }
            if !self.exited(5_000)? {
                return Err(io::ErrorKind::TimedOut.into());
            }
            Ok(())
        }

        pub fn stop_external(&self, takeover: bool) -> io::Result<()> {
            // Attaching to a console affects the whole process. Use a helper and
            // pass the verified handle so it never has to reopen a PID.
            if self.stop_in_helper().is_ok() && self.exited(0)? {
                return Ok(());
            }
            self.stop(takeover)
        }

        fn stop_in_helper(&self) -> io::Result<()> {
            let mut child = Command::new(std::env::current_exe()?)
                .arg(CONSOLE_HELPER)
                .creation_flags(CREATE_NO_WINDOW)
                .stdin(Stdio::piped())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()?;
            let result = self.transfer_handle(&mut child).and_then(|()| {
                let deadline = Instant::now() + CONSOLE_TIMEOUT;
                while Instant::now() < deadline {
                    if let Some(status) = child.try_wait()? {
                        return if status.success() {
                            Ok(())
                        } else {
                            Err(io::Error::other("console helper failure"))
                        };
                    }
                    thread::sleep(Duration::from_millis(25));
                }
                Err(io::ErrorKind::TimedOut.into())
            });
            if result.is_err() {
                let _ = child.kill();
                let _ = child.wait();
            }
            result
        }

        fn transfer_handle(&self, child: &mut Child) -> io::Result<()> {
            let mut remote_handle: HANDLE = ptr::null_mut();
            let duplicated = unsafe {
                DuplicateHandle(
                    GetCurrentProcess(),
                    self.0.as_raw_handle(),
                    child.as_raw_handle(),
                    &mut remote_handle,
                    0,
                    0,
                    DUPLICATE_SAME_ACCESS,
                )
            };
            if duplicated == 0 {
                return Err(io::Error::last_os_error());
            }
            let mut stdin = child.stdin.take().ok_or(io::ErrorKind::BrokenPipe)?;
            writeln!(stdin, "{}", remote_handle as usize)
        }
    }

    pub fn run_console_helper() -> Option<io::Result<()>> {
        (std::env::args_os().nth(1).as_deref() == Some(CONSOLE_HELPER.as_ref()))
            .then(stop_and_reset_from_pipe)
    }

    fn stop_and_reset_from_pipe() -> io::Result<()> {
        let mut input = String::new();
        io::stdin().read_line(&mut input)?;
        let raw = input
            .trim()
            .parse::<usize>()
            .map_err(|_| io::ErrorKind::InvalidInput)? as HANDLE;
        let pid = unsafe { GetProcessId(raw) };
        if pid == 0 || pid == std::process::id() {
            return Err(io::ErrorKind::InvalidInput.into());
        }
        let process = Process(unsafe { OwnedHandle::from_raw_handle(raw) });
        super::super::console::stop_and_reset(pid, || process.stop(false))
    }
}

#[cfg(target_os = "linux")]
mod platform {
    use super::*;
    use std::{
        fs,
        os::fd::{AsRawFd, FromRawFd, OwnedFd},
        ptr,
    };

    pub struct Process(OwnedFd);

    impl Process {
        pub fn confirm(pid: u32, record: &Value, executable: &Path) -> Option<Self> {
            let pid = i32::try_from(pid).ok()?;
            let fd = unsafe { libc::syscall(libc::SYS_pidfd_open, pid, 0u32) };
            if fd < 0 {
                return None;
            }
            let process = Self(unsafe { OwnedFd::from_raw_fd(fd as i32) });
            let folder = Path::new("/proc").join(pid.to_string());
            if folder.join("exe").canonicalize().ok()? != executable.canonicalize().ok()? {
                return None;
            }
            let stat = fs::read_to_string(folder.join("stat")).ok()?;
            let (_, rest) = stat.rsplit_once(") ")?;
            let ticks = rest.split_ascii_whitespace().nth(19)?.parse::<u64>().ok()?;
            // Claude Code records the kernel start tick when available.
            match &record["procStart"] {
                Value::Null => {}
                Value::String(start) if start.parse::<u64>().ok() == Some(ticks) => {}
                _ => return None,
            }
            let ticks_per_second =
                u64::try_from(unsafe { libc::sysconf(libc::_SC_CLK_TCK) }).ok()?;
            let boot = fs::read_to_string("/proc/stat").ok()?;
            let boot = boot
                .lines()
                .find_map(|line| line.strip_prefix("btime "))?
                .parse::<u64>()
                .ok()?;
            let started = boot
                .checked_mul(1_000)?
                .checked_add(ticks.checked_mul(1_000)?.checked_div(ticks_per_second)?)?;
            (matches_start(record, started) && !process.exited(0).ok()?).then_some(process)
        }

        fn exited(&self, timeout_ms: i32) -> io::Result<bool> {
            let mut poll = libc::pollfd {
                fd: self.0.as_raw_fd(),
                events: libc::POLLIN,
                revents: 0,
            };
            match unsafe { libc::poll(&mut poll, 1, timeout_ms) } {
                0 => Ok(false),
                1 if poll.revents & (libc::POLLIN | libc::POLLHUP) != 0 => Ok(true),
                _ => Err(io::Error::last_os_error()),
            }
        }

        fn signal(&self, signal: i32) -> io::Result<()> {
            let result = unsafe {
                libc::syscall(
                    libc::SYS_pidfd_send_signal,
                    self.0.as_raw_fd(),
                    signal,
                    ptr::null::<libc::siginfo_t>(),
                    0u32,
                )
            };
            if result == 0 {
                return Ok(());
            }
            let error = io::Error::last_os_error();
            match error.raw_os_error() {
                Some(libc::ESRCH) => Ok(()),
                _ => Err(error),
            }
        }

        pub fn stop_external(&self, takeover: bool) -> io::Result<()> {
            self.signal(libc::SIGTERM)?;
            if !takeover || self.exited(5_000)? {
                return Ok(());
            }
            self.signal(libc::SIGKILL)?;
            if !self.exited(3_000)? {
                return Err(io::ErrorKind::TimedOut.into());
            }
            Ok(())
        }
    }

    #[cfg(test)]
    #[test]
    fn rejects_a_stale_linux_start_tick_with_a_recent_registration() {
        let pid = std::process::id();
        let executable = std::env::current_exe().unwrap();
        let stat = fs::read_to_string("/proc/self/stat").unwrap();
        let (_, rest) = stat.rsplit_once(") ").unwrap();
        let ticks: u64 = rest
            .split_ascii_whitespace()
            .nth(19)
            .unwrap()
            .parse()
            .unwrap();
        let mut record = serde_json::json!({"startedAt":crate::sources::now()});
        assert!(Process::confirm(pid, &record, &executable).is_some());

        record["procStart"] = serde_json::json!((ticks + 1).to_string());
        assert!(Process::confirm(pid, &record, &executable).is_none());

        record["procStart"] = serde_json::json!(ticks.to_string());
        assert!(Process::confirm(pid, &record, &executable).is_some());
    }
}

#[cfg(not(any(windows, target_os = "linux")))]
mod platform {
    use super::*;

    pub struct Process;

    impl Process {
        pub fn confirm(_: u32, _: &Value, _: &Path) -> Option<Self> {
            None
        }

        pub fn stop_external(&self, _: bool) -> io::Result<()> {
            Err(io::ErrorKind::Unsupported.into())
        }
    }
}

pub use platform::Process;
#[cfg(windows)]
pub use platform::run_console_helper;
