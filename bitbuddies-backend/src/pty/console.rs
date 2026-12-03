use std::{
    io,
    os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle},
    ptr, thread,
    time::Duration,
};
use windows_sys::Win32::{
    Foundation::{GENERIC_READ, GENERIC_WRITE, INVALID_HANDLE_VALUE},
    Storage::FileSystem::{CreateFileW, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING},
    System::Console::{
        AttachConsole, ENABLE_ECHO_INPUT, ENABLE_LINE_INPUT, ENABLE_PROCESSED_INPUT,
        ENABLE_PROCESSED_OUTPUT, ENABLE_VIRTUAL_TERMINAL_INPUT, ENABLE_VIRTUAL_TERMINAL_PROCESSING,
        FreeConsole, GetConsoleMode, SetConsoleMode, WriteConsoleW,
    },
};

// Disable mouse and focus reports, bracketed paste, extended keyboard modes and
// the alternate screen. Restore the cursor and text attributes.
const RESET: &str = concat!(
    "\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1006l\x1b[?1004l\x1b[?2004l\x1b[?2031l",
    "\x1b[?9001l\x1b[<u\x1b[>4;0m\x1b[?25h\x1b[0m\r\n",
);

pub(super) fn stop_and_reset(pid: u32, stop: impl FnOnce() -> io::Result<()>) -> io::Result<()> {
    // Only the short-lived helper attaches to the external terminal.
    unsafe { FreeConsole() };
    if unsafe { AttachConsole(pid) } == 0 {
        return stop();
    }
    stop()?;
    // Give the console host time to settle after the session exits.
    thread::sleep(Duration::from_millis(150));
    if let Some(input) = device("CONIN$") {
        let handle = input.as_raw_handle();
        let mut mode = 0;
        if unsafe { GetConsoleMode(handle, &mut mode) } != 0 {
            mode &= !ENABLE_VIRTUAL_TERMINAL_INPUT;
            mode |= ENABLE_PROCESSED_INPUT | ENABLE_LINE_INPUT | ENABLE_ECHO_INPUT;
            unsafe { SetConsoleMode(handle, mode) };
        }
    }
    if let Some(output) = device("CONOUT$") {
        let handle = output.as_raw_handle();
        let mut mode = 0;
        if unsafe { GetConsoleMode(handle, &mut mode) } != 0 {
            mode |= ENABLE_PROCESSED_OUTPUT | ENABLE_VIRTUAL_TERMINAL_PROCESSING;
            unsafe { SetConsoleMode(handle, mode) };
        }
        let reset: Vec<_> = RESET.encode_utf16().collect();
        let mut written = 0;
        unsafe {
            WriteConsoleW(
                handle,
                reset.as_ptr(),
                reset.len() as u32,
                &mut written,
                ptr::null(),
            );
        }
    }
    Ok(())
}

fn device(name: &str) -> Option<OwnedHandle> {
    let name: Vec<_> = name.encode_utf16().chain([0]).collect();
    let handle = unsafe {
        CreateFileW(
            name.as_ptr(),
            GENERIC_READ | GENERIC_WRITE,
            FILE_SHARE_READ | FILE_SHARE_WRITE,
            ptr::null(),
            OPEN_EXISTING,
            0,
            ptr::null_mut(),
        )
    };
    (handle != INVALID_HANDLE_VALUE).then(|| unsafe { OwnedHandle::from_raw_handle(handle) })
}
