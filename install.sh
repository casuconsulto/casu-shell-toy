#!/bin/sh
# box setup (cloudzy): user, dirs, rootfs skeleton, units, caddy block.
# idempotent. run as root on the box; casu-shell binary must already be
# at /usr/local/bin/casu-shell (scp'd by deploy step).
set -eu
id casushelltoy >/dev/null 2>&1 || useradd --system --home /var/lib/casu-shell-toy --shell /usr/sbin/nologin casushelltoy
mkdir -p /var/lib/casu-shell-toy/sessions /var/lib/casu-shell-toy/rootfs/usr /var/lib/casu-shell-toy/rootfs/home/guest /var/lib/casu-shell-toy/rootfs/tmp /var/lib/casu-shell-toy/rootfs/proc /var/lib/casu-shell-toy/rootfs/dev /srv/casu-shell-toy
ln -sfn usr/bin /var/lib/casu-shell-toy/rootfs/bin
ln -sfn usr/lib /var/lib/casu-shell-toy/rootfs/lib
ln -sfn usr/lib64 /var/lib/casu-shell-toy/rootfs/lib64
ln -sfn usr/sbin /var/lib/casu-shell-toy/rootfs/sbin
mkdir -p /var/lib/casu-shell-toy/rootfs/usr/local/bin
chown -R casushelltoy:casushelltoy /var/lib/casu-shell-toy/sessions
chmod -R a+rX /srv/casu-shell-toy
chmod 751 /var/lib/casu-shell-toy; chmod 750 /var/lib/casu-shell-toy/sessions
cp /srv/casu-shell-toy/units/casu-shell-toy.service /srv/casu-shell-toy/units/casu-shell-toy-helper.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable casu-shell-toy-helper casu-shell-toy
# caddy: specific block before wildcard toys block, idempotent marker
if ! grep -q 'casu-shell.toys.casuconsulto.click' /etc/caddy/Caddyfile; then
  cp /etc/caddy/Caddyfile "/etc/caddy/Caddyfile.bak-casu-shell-toy-$(date +%Y%m%d%H%M%S)"
  cat >> /etc/caddy/Caddyfile <<'CADDY'

casu-shell.toys.casuconsulto.click {
	tls {
		on_demand
	}
	reverse_proxy 127.0.0.1:8029
}
CADDY
fi
caddy validate --config /etc/caddy/Caddyfile
systemctl reload caddy
systemctl restart casu-shell-toy-helper casu-shell-toy
