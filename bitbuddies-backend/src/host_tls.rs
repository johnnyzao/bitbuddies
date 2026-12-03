use crate::{
    config,
    host_files::{error, optional, private_dir, write},
    host_mdns,
    office::{display_path, unique_id},
};
use serde_json::{Value, json};
use std::{
    collections::BTreeSet,
    fs, io,
    net::{Ipv4Addr, UdpSocket},
    path::{Path, PathBuf},
    process::{Command, Output, Stdio},
};

pub const REMOTE_PREFIX: &str = "BITBUDDIES_REMOTE_";

pub fn valid_label(label: &str) -> bool {
    (1..=63).contains(&label.len())
        && !label.starts_with('-')
        && !label.ends_with('-')
        && label
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
}

pub fn valid_domain(domain: &str) -> bool {
    domain.len() <= 253
        && domain.contains('.')
        && domain.split('.').all(valid_label)
        && domain
            .rsplit('.')
            .next()
            .is_some_and(|label| label.bytes().any(|b| !b.is_ascii_digit()))
}

pub fn default_dir(home: &Path) -> PathBuf {
    home.join(".bitbuddies/remote-tls")
}

fn executable() -> io::Result<PathBuf> {
    let bin = config::executable("BITBUDDIES_OPENSSL_BIN", "openssl").or_else(|| {
        if cfg!(windows) && config::setting("BITBUDDIES_OPENSSL_BIN").is_err() {
            let git = PathBuf::from(r"C:\Program Files\Git\usr\bin\openssl.exe");
            return git.is_file().then_some(git);
        }
        None
    });
    bin.ok_or_else(|| {
        error("OpenSSL is unavailable. Configure BITBUDDIES_OPENSSL_BIN or add OpenSSL to PATH.")
    })
}

fn openssl(bin: &Path, cwd: &Path, args: &[&str]) -> io::Result<Output> {
    let mut cmd = Command::new(bin);
    cmd.current_dir(display_path(cwd))
        .args(args)
        .stdin(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    cmd.output()
}

fn checked(bin: &Path, cwd: &Path, args: &[&str]) -> io::Result<Vec<u8>> {
    let result = openssl(bin, cwd, args)?;
    if !result.status.success() {
        let last = String::from_utf8_lossy(&result.stderr)
            .lines()
            .last()
            .unwrap_or_default()
            .trim()
            .chars()
            .take(240)
            .collect::<String>();
        return Err(error(format!("OpenSSL {} failed. {last}", args[0])));
    }
    Ok(result.stdout)
}

fn works(bin: &Path, cwd: &Path, args: &[&str]) -> bool {
    openssl(bin, cwd, args).is_ok_and(|output| output.status.success())
}

pub fn primary_ip() -> Option<Ipv4Addr> {
    // Connecting this datagram socket selects the outgoing interface without transmitting data.
    let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).ok()?;
    socket.connect((Ipv4Addr::new(192, 0, 2, 1), 9)).ok()?;
    match socket.local_addr().ok()?.ip() {
        std::net::IpAddr::V4(ip) if !ip.is_loopback() && !ip.is_unspecified() => Some(ip),
        _ => None,
    }
}

fn private_ip(ip: &Ipv4Addr) -> bool {
    ip.is_private() || ip.is_loopback() || ip.is_link_local()
}

fn targets(name: &str, domain: Option<&str>) -> io::Result<(BTreeSet<String>, BTreeSet<Ipv4Addr>)> {
    if !valid_label(name) || domain.is_some_and(|d| !valid_domain(d)) {
        return Err(error("Invalid HTTPS name or domain."));
    }
    let mut dns = BTreeSet::from(["localhost".into(), format!("{name}.local")]);
    if let Some(domain) = domain {
        dns.insert(domain.into());
    }
    let hostname = std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .ok();
    if let Some(label) = hostname
        .as_deref()
        .and_then(|host| host.split('.').next())
        .map(str::to_ascii_lowercase)
        .filter(|name| valid_label(name))
    {
        dns.insert(format!("{label}.local"));
    }
    let mut ips = BTreeSet::from([Ipv4Addr::LOCALHOST]);
    ips.extend(primary_ip().filter(private_ip));
    ips.extend(host_mdns::local_ipv4s().into_iter().filter(private_ip));
    Ok((dns, ips))
}

fn allowed_domains(dns: &BTreeSet<String>) -> Vec<String> {
    ["localhost".to_owned(), "local".to_owned()]
        .into_iter()
        .chain(
            dns.iter()
                .filter(|name| *name != "localhost" && !name.ends_with(".local"))
                .cloned(),
        )
        .collect()
}

struct Work(PathBuf);

impl Drop for Work {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

pub struct Certificates {
    pub server: PathBuf,
    pub fingerprint: String,
    pub new_ca: bool,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore = "uses the local OpenSSL executable with a disposable CA"]
    fn renews_a_leaf_under_the_same_authority_and_removes_issuance_staging() {
        let home = Work(std::env::temp_dir().join(format!("bitbuddies-tls-test-{}", unique_id())));
        private_dir(&home.0).unwrap();
        let name = "bb-tls-fixture";
        let first = ensure(&home.0, name, None, true).unwrap();
        assert!(first.new_ca);
        let leaf_path = first.server.join("server.crt");
        let original_leaf = fs::read(&leaf_path).unwrap();
        let original_ca = fs::read(first.server.join("ca.crt")).unwrap();
        assert!(!first.server.join("ca.key").exists());
        let unchanged = ensure(&home.0, name, None, false).unwrap();
        assert!(!unchanged.new_ca);
        assert_eq!(fs::read(&leaf_path).unwrap(), original_leaf);
        fs::write(&leaf_path, b"interrupted test fixture").unwrap();

        let renewed = ensure(&home.0, name, None, false).unwrap();
        assert!(!renewed.new_ca);
        assert_eq!(renewed.fingerprint, first.fingerprint);
        assert_eq!(fs::read(renewed.server.join("ca.crt")).unwrap(), original_ca);
        assert_ne!(fs::read(&leaf_path).unwrap(), original_leaf);
        let openssl = executable().unwrap();
        assert!(works(&openssl, &renewed.server, &[
            "verify", "-CAfile", "ca.crt", "-purpose", "sslserver",
            "-verify_hostname", "bb-tls-fixture.local", "server.crt",
        ]));
        assert!(works(&openssl, &renewed.server, &[
            "verify", "-CAfile", "ca.crt", "-purpose", "sslserver",
            "-verify_ip", "127.0.0.1", "server.crt",
        ]));
        assert!(!fs::read_dir(default_dir(&home.0)).unwrap().flatten()
            .any(|entry| entry.file_name().to_string_lossy().starts_with(".issuing-")));
    }
}

pub fn ensure(
    home: &Path,
    name: &str,
    domain: Option<&str>,
    setup: bool,
) -> io::Result<Certificates> {
    let (dns, ips) = targets(name, domain)?;
    let base = default_dir(home);
    let ca = base.join("ca");
    let server = base.join("server");
    let bin = executable()?;
    private_dir(&base)?;
    let lock_path = base.join(".issuance.lock");
    if fs::symlink_metadata(&lock_path).is_ok_and(|meta| meta.file_type().is_symlink()) {
        return Err(error(
            "The TLS coordination file is a symbolic link.",
        ));
    }
    let lock = fs::OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(lock_path)?;
    lock.try_lock()
        .map_err(|_| error("A TLS certificate operation is already in progress."))?;
    let ca_covers = optional(&ca.join("constraints.json"))?
        .and_then(|raw| serde_json::from_slice::<Value>(&raw).ok())
        .and_then(|data| data["dns"].as_array().cloned())
        .is_some_and(|allowed| {
            dns.iter().all(|name| {
                allowed.iter().filter_map(Value::as_str).any(|domain| {
                    name == domain
                        || name
                            .strip_suffix(domain)
                            .is_some_and(|prefix| prefix.ends_with('.'))
                })
            })
        });
    let usable_ca = ca_covers
        && ca.join("ca.key").is_file()
        && ca.join("ca.crt").is_file()
        && works(
            &bin,
            &ca,
            &["x509", "-in", "ca.crt", "-checkend", "2592000", "-noout"],
        );
    if !usable_ca && !setup {
        return Err(error(
            "Local CA is not available for these addresses. Run remote setup.",
        ));
    }
    if usable_ca
        && !setup
        && server.join("server.key").is_file()
        && server.join("ca.crt").is_file()
        && works(
            &bin,
            &server,
            &[
                "x509",
                "-in",
                "server.crt",
                "-checkend",
                "2592000",
                "-noout",
            ],
        )
        && dns.iter().all(|name| {
            works(
                &bin,
                &server,
                &[
                    "verify",
                    "-CAfile",
                    "ca.crt",
                    "-purpose",
                    "sslserver",
                    "-verify_hostname",
                    name,
                    "server.crt",
                ],
            )
        })
        && ips.iter().all(|ip| {
            works(
                &bin,
                &server,
                &[
                    "verify",
                    "-CAfile",
                    "ca.crt",
                    "-purpose",
                    "sslserver",
                    "-verify_ip",
                    &ip.to_string(),
                    "server.crt",
                ],
            )
        })
    {
        return Ok(Certificates {
            server,
            fingerprint: fingerprint(&bin, &ca)?,
            new_ca: false,
        });
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&base, fs::Permissions::from_mode(0o700))?;
    }
    let working = Work(base.join(format!(".issuing-{}", unique_id())));
    private_dir(&working.0)?;
    let dns_constraints = allowed_domains(&dns);
    if usable_ca {
        for name in ["ca.key", "ca.crt"] {
            fs::copy(ca.join(name), working.0.join(name))?;
        }
    } else {
        let mut conf = String::from(
            "[req]\ndistinguished_name=dn\nprompt=no\nx509_extensions=v3_ca\n[dn]\nCN=BitBuddies local CA\nO=BitBuddies\n[v3_ca]\nbasicConstraints=critical,CA:TRUE,pathlen:0\nkeyUsage=critical,keyCertSign,cRLSign\nsubjectKeyIdentifier=hash\nnameConstraints=critical,@constraints\n[constraints]\n",
        );
        for (index, domain) in dns_constraints.iter().enumerate() {
            conf.push_str(&format!("permitted;DNS.{index}={domain}\n"));
        }
        for (index, subnet) in [
            "127.0.0.0/255.0.0.0",
            "10.0.0.0/255.0.0.0",
            "172.16.0.0/255.240.0.0",
            "192.168.0.0/255.255.0.0",
            "169.254.0.0/255.255.0.0",
        ]
        .iter()
        .enumerate()
        {
            conf.push_str(&format!("permitted;IP.{index}={subnet}\n"));
        }
        fs::write(working.0.join("ca.cnf"), conf)?;
        checked(
            &bin,
            &working.0,
            &[
                "req", "-x509", "-new", "-newkey", "rsa:2048", "-nodes", "-sha256", "-days",
                "3650", "-keyout", "ca.key", "-out", "ca.crt", "-config", "ca.cnf",
            ],
        )?;
    }
    let sans = dns
        .iter()
        .map(|name| format!("DNS:{name}"))
        .chain(ips.iter().map(|ip| format!("IP:{ip}")))
        .collect::<Vec<_>>()
        .join(",");
    let extensions = format!(
        "basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectKeyIdentifier=hash\nauthorityKeyIdentifier=keyid,issuer\nsubjectAltName={sans}\n"
    );
    fs::write(working.0.join("server.ext"), extensions)?;
    checked(
        &bin,
        &working.0,
        &[
            "req",
            "-new",
            "-newkey",
            "rsa:2048",
            "-nodes",
            "-sha256",
            "-keyout",
            "server.key",
            "-out",
            "server.csr",
            "-subj",
            &format!("/CN={name}.local/O=BitBuddies"),
        ],
    )?;
    let mut random = [0; 16];
    getrandom::fill(&mut random).map_err(|error| io::Error::other(error.to_string()))?;
    let serial = format!(
        "0x{}",
        random
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect::<String>()
    );
    checked(
        &bin,
        &working.0,
        &[
            "x509",
            "-req",
            "-in",
            "server.csr",
            "-CA",
            "ca.crt",
            "-CAkey",
            "ca.key",
            "-sha256",
            "-days",
            "397",
            "-set_serial",
            &serial,
            "-extfile",
            "server.ext",
            "-out",
            "server.crt",
        ],
    )?;
    checked(
        &bin,
        &working.0,
        &[
            "verify",
            "-CAfile",
            "ca.crt",
            "-purpose",
            "sslserver",
            "server.crt",
        ],
    )?;
    let fingerprint = fingerprint(&bin, &working.0)?;
    let ca_public = fs::read(working.0.join("ca.crt"))?;
    let mut updates = vec![
        (
            server.join("server.key"),
            fs::read(working.0.join("server.key"))?,
            true,
        ),
        (server.join("ca.crt"), ca_public.clone(), true),
        (
            server.join("server.crt"),
            fs::read(working.0.join("server.crt"))?,
            true,
        ),
    ];
    if !usable_ca {
        updates.splice(
            0..0,
            [
                (
                    ca.join("ca.key"),
                    fs::read(working.0.join("ca.key"))?,
                    false,
                ),
                (ca.join("ca.crt"), ca_public, false),
                (
                    ca.join("constraints.json"),
                    serde_json::to_vec(&json!({"dns":dns_constraints}))?,
                    false,
                ),
            ],
        );
    }
    publish(updates)?;
    Ok(Certificates {
        server,
        fingerprint,
        new_ca: !usable_ca,
    })
}

fn publish(updates: Vec<(PathBuf, Vec<u8>, bool)>) -> io::Result<()> {
    let mut originals = Vec::with_capacity(updates.len());
    for (path, _, _) in &updates {
        originals.push(optional(path)?);
    }
    for (index, (path, bytes, public)) in updates.iter().enumerate() {
        let result = write(path, originals[index].as_deref(), bytes, false)
            .and_then(|_| allow_container(path, *public));
        if let Err(err) = result {
            for (i, (path, bytes, public)) in updates[..=index].iter().enumerate().rev() {
                if optional(path).is_ok_and(|value| value.as_deref() == Some(bytes.as_slice())) {
                    if let Some(before) = &originals[i] {
                        let _ = write(path, Some(bytes), before, false)
                            .and_then(|_| allow_container(path, *public));
                    } else {
                        let _ = fs::remove_file(path);
                    }
                }
            }
            return Err(err);
        }
    }
    Ok(())
}

fn allow_container(path: &Path, mountable: bool) -> io::Result<()> {
    #[cfg(unix)]
    if mountable {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(0o644))?;
        if let Some(parent) = path.parent() {
            fs::set_permissions(parent, fs::Permissions::from_mode(0o755))?;
        }
    }
    #[cfg(not(unix))]
    let _ = (path, mountable);
    Ok(())
}

fn fingerprint(bin: &Path, dir: &Path) -> io::Result<String> {
    let raw = checked(
        bin,
        dir,
        &["x509", "-in", "ca.crt", "-noout", "-fingerprint", "-sha256"],
    )?;
    Ok(String::from_utf8_lossy(&raw).trim().to_owned())
}
