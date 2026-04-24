#!/bin/sh
set -eu

# FE uplinks to leaf1/leaf2: native storage on bond0, tagged VLANs 210/220/1000.
ip link show bond0 >/dev/null 2>&1 || ip link add bond0 type bond mode 802.3ad
ip link set dev bond0 type bond xmit_hash_policy layer3+4
ip link set dev eth9 down
ip link set dev eth10 down
ip link set dev eth9 master bond0
ip link set dev eth10 master bond0
ip link set dev eth9 up
ip link set dev eth10 up
ip link set dev bond0 type bond lacp_rate fast
ip link set dev bond0 up

ip link show bond0.210 >/dev/null 2>&1 || ip link add link bond0 name bond0.210 type vlan id 210
ip link show bond0.220 >/dev/null 2>&1 || ip link add link bond0 name bond0.220 type vlan id 220
ip link show bond0.1000 >/dev/null 2>&1 || ip link add link bond0 name bond0.1000 type vlan id 1000
ip link set dev bond0.210 up
ip link set dev bond0.220 up
ip link set dev bond0.1000 up

ip addr replace 192.168.100.17/24 dev bond0
ip addr replace 10.20.1.17/24 dev bond0.210
ip addr replace 10.20.2.17/24 dev bond0.220
ip addr replace 10.100.0.17/24 dev bond0.1000

ip route replace 10.10.1.0/24 via 10.100.0.1 dev bond0.1000
ip route replace 10.10.2.0/24 via 10.100.0.1 dev bond0.1000
ip route replace default via 10.100.0.1 dev bond0.1000
while ip -6 route del default dev eth0 >/dev/null 2>&1; do :; done
ip -6 route add default via 3fff:172:20:20::1 dev eth0 metric 2048
