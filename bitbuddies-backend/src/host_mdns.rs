use crate::{
    config,
    host_tls::{primary_ip, valid_label},
};
use std::{future::pending, io, net::Ipv4Addr, process::ExitStatus, time::Duration};
use tokio::process::Child;

fn publisher(platform: &str) -> io::Result<&'static str> {
    match platform {
        "macos" => Ok("dns-sd"),
        "linux" => Ok("avahi-publish"),
        _ => Err(io::Error::other(
            ".local advertising is available on macOS and Linux.",
        )),
    }
}

fn arguments(program: &str, name: &str, address: Ipv4Addr, port: u16) -> Vec<String> {
    let host = format!("{name}.local");
    if program == "dns-sd" {
        vec![
            "-P".into(),
            format!("BitBuddies ({name})"),
            "_https._tcp".into(),
            "local".into(),
            port.to_string(),
            host,
            address.to_string(),
        ]
    } else {
        vec!["-a".into(), "-R".into(), host, address.to_string()]
    }
}

#[cfg(unix)]
pub fn local_ipv4s() -> Vec<Ipv4Addr> {
    let usable = |address: &Ipv4Addr| !address.is_unspecified() && !address.is_loopback();
    let mut head = std::ptr::null_mut();
    // getifaddrs owns this linked list until freeifaddrs. Copy the IPv4 address before freeing it.
    unsafe {
        if libc::getifaddrs(&mut head) != 0 {
            return Vec::new();
        }
        let mut current = head;
        let mut selected = Vec::new();
        while let Some(interface) = current.as_ref() {
            if interface.ifa_flags & libc::IFF_UP as u32 != 0
                && let Some(address) = interface.ifa_addr.as_ref()
                && i32::from(address.sa_family) == libc::AF_INET
            {
                let address = &*interface.ifa_addr.cast::<libc::sockaddr_in>();
                let address = Ipv4Addr::from(address.sin_addr.s_addr.to_ne_bytes());
                if usable(&address) {
                    selected.push(address);
                }
            }
            current = interface.ifa_next;
        }
        if !head.is_null() {
            libc::freeifaddrs(head);
        }
        selected
    }
}

#[cfg(windows)]
pub fn local_ipv4s() -> Vec<Ipv4Addr> {
    use std::mem::{MaybeUninit, size_of};
    use windows_sys::Win32::{
        Foundation::ERROR_BUFFER_OVERFLOW,
        NetworkManagement::{
            IpHelper::{
                GAA_FLAG_SKIP_ANYCAST, GAA_FLAG_SKIP_DNS_SERVER, GAA_FLAG_SKIP_MULTICAST,
                GetAdaptersAddresses, IP_ADAPTER_ADDRESSES_LH,
            },
            Ndis::IfOperStatusUp,
        },
        Networking::WinSock::{AF_INET, SOCKADDR_IN},
    };
    let mut bytes = 15_000u32;
    for _ in 0..3 {
        let elements = (bytes as usize).div_ceil(size_of::<IP_ADAPTER_ADDRESSES_LH>());
        let mut buffer = vec![MaybeUninit::<IP_ADAPTER_ADDRESSES_LH>::uninit(); elements];
        let mut current = buffer.as_mut_ptr().cast::<IP_ADAPTER_ADDRESSES_LH>();
        // Windows initializes the aligned buffer and owns the layout of its linked records.
        // Both lists and their socket addresses are traversed before the buffer is dropped.
        unsafe {
            let result = GetAdaptersAddresses(
                u32::from(AF_INET),
                GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_DNS_SERVER | GAA_FLAG_SKIP_MULTICAST,
                std::ptr::null(),
                current,
                &mut bytes,
            );
            if result == ERROR_BUFFER_OVERFLOW && bytes <= 4 * 1024 * 1024 {
                continue;
            }
            if result != 0 {
                return Vec::new();
            }
            let mut addresses = Vec::new();
            while let Some(adapter) = current.as_ref() {
                if adapter.OperStatus == IfOperStatusUp {
                    let mut next = adapter.FirstUnicastAddress;
                    while let Some(entry) = next.as_ref() {
                        let addr = entry.Address.lpSockaddr;
                        if entry.Address.iSockaddrLength >= size_of::<SOCKADDR_IN>() as i32
                            && addr.as_ref().is_some_and(|addr| addr.sa_family == AF_INET)
                        {
                            let addr = &*addr.cast::<SOCKADDR_IN>();
                            let ip = Ipv4Addr::from(addr.sin_addr.S_un.S_addr.to_ne_bytes());
                            if !ip.is_loopback() && !ip.is_unspecified() {
                                addresses.push(ip);
                            }
                        }
                        next = entry.Next;
                    }
                }
                current = adapter.Next;
            }
            return addresses;
        }
    }
    Vec::new()
}

#[cfg(not(any(unix, windows)))]
pub fn local_ipv4s() -> Vec<Ipv4Addr> {
    Vec::new()
}

struct Advertisement {
    address: Ipv4Addr,
    publisher: Child,
}

fn select_address(
    primary: Option<Ipv4Addr>,
    active: Option<Ipv4Addr>,
    interfaces: &[Ipv4Addr],
) -> Option<Ipv4Addr> {
    primary
        .or(active.filter(|address| interfaces.contains(address)))
        .or_else(|| interfaces.first().copied())
}

async fn publisher_finished(active: &mut Option<Advertisement>) -> io::Result<ExitStatus> {
    match active {
        Some(lease) => lease.publisher.wait().await,
        None => pending().await,
    }
}

async fn close_publisher(active: &mut Option<Advertisement>) {
    if let Some(mut old) = active.take() {
        let _ = old.publisher.kill().await;
    }
}

#[tokio::main]
pub async fn run(mut args: impl Iterator<Item = String>) -> io::Result<()> {
    if let Some(arg) = args.next() {
        if matches!(arg.as_str(), "--help" | "-h") {
            println!(
                "bitbuddies-backend bitbuddies-remote-mdns (BITBUDDIES_REMOTE_NAME, BITBUDDIES_REMOTE_PORT)"
            );
            return Ok(());
        }
        return Err(io::Error::other("Run bitbuddies-remote-mdns without arguments."));
    }
    let program = publisher(std::env::consts::OS)?;
    let name = config::setting("BITBUDDIES_REMOTE_NAME")
        .ok()
        .map(|name| name.trim().to_ascii_lowercase())
        .filter(|name| valid_label(name))
        .ok_or_else(|| {
            io::Error::other("Set BITBUDDIES_REMOTE_NAME with a valid .local name.")
        })?;
    let port = config::setting("BITBUDDIES_REMOTE_PORT")
        .ok()
        .and_then(|port| port.trim().parse().ok())
        .filter(|&port| port != 0)
        .unwrap_or(4748);
    let mut active = None;
    let mut ticker = tokio::time::interval(Duration::from_secs(20));
    ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    let shutdown = crate::shutdown_signal();
    tokio::pin!(shutdown);
    let result = loop {
        tokio::select! {
            result = &mut shutdown => break result,
            result = publisher_finished(&mut active) => {
                if let Err(error) = result {
                    eprintln!("Could not wait for {program} ({error}).");
                }
                // Retry on the next scheduled network check, not in a crash loop.
                active = None;
            }
            _ = ticker.tick() => {
                let advertised = active.as_ref().map(|lease| lease.address);
                let primary = primary_ip();
                let interfaces = if primary.is_none() { local_ipv4s() } else { Vec::new() };
                let address = select_address(primary, advertised, &interfaces);
                if advertised == address {
                    continue;
                }
                close_publisher(&mut active).await;
                if let Some(address) = address {
                    let launched = tokio::process::Command::new(program)
                        .args(arguments(program, &name, address, port))
                        .stdin(std::process::Stdio::null())
                        .stdout(std::process::Stdio::null())
                        .kill_on_drop(true)
                        .spawn();
                    match launched {
                        Ok(process) => {
                            eprintln!("Advertising {name}.local on {address}.");
                            active = Some(Advertisement { address, publisher: process });
                        }
                        Err(error) => eprintln!("Failed to start {program} ({error})."),
                    }
                } else {
                    eprintln!("mDNS advertising paused because the network is unavailable.");
                }
            }
        }
    };
    close_publisher(&mut active).await;
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mdns_uses_the_platform_publisher_and_validates_the_label() {
        let address = Ipv4Addr::new(192, 168, 1, 30);
        assert_eq!(
            arguments(publisher("linux").unwrap(), "bitbuddies", address, 443),
            ["-a", "-R", "bitbuddies.local", "192.168.1.30"]
        );
        assert_eq!(
            arguments(publisher("macos").unwrap(), "bitbuddies", address, 4748),
            [
                "-P",
                "BitBuddies (bitbuddies)",
                "_https._tcp",
                "local",
                "4748",
                "bitbuddies.local",
                "192.168.1.30"
            ]
        );
        assert!(publisher("windows").is_err());
        assert!(valid_label("bitbuddies-2"));
        assert!(!valid_label("bitbuddies.local"));
        assert!(!valid_label("-bitbuddies"));
        assert!(!valid_label("bitbuddies-"));
        assert!(!valid_label(&"a".repeat(64)));
    }

    #[test]
    fn keeps_an_available_fallback_but_moves_when_the_primary_address_changes() {
        let wifi = Ipv4Addr::new(192, 168, 1, 21);
        let wired = Ipv4Addr::new(10, 4, 12, 3);
        assert_eq!(select_address(None, Some(wifi), &[wired, wifi]), Some(wifi));
        assert_eq!(select_address(None, Some(wifi), &[wired]), Some(wired));
        assert_eq!(select_address(Some(wifi), Some(wired), &[wired, wifi]), Some(wifi));
        assert_eq!(select_address(None, Some(wifi), &[]), None);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn watches_a_publisher_exit_without_waiting_for_the_address_timer() {
        let mut active = Some(Advertisement {
            address: Ipv4Addr::LOCALHOST,
            publisher: tokio::process::Command::new("sh").args(["-c", "exit 7"]).kill_on_drop(true).spawn().unwrap(),
        });
        let status = tokio::time::timeout(Duration::from_secs(3), publisher_finished(&mut active))
            .await.unwrap().unwrap();
        assert_eq!(status.code(), Some(7));
        close_publisher(&mut active).await;
        assert!(active.is_none());
    }
}
