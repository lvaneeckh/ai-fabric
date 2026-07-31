# Active/Active bond
ip link add bond0 type bond mode 802.3ad
ip link set dev bond0 type bond xmit_hash_policy layer3+4
ip link set dev eth9 down
ip link set dev eth10 down
ip link set eth9 master bond0
ip link set eth10 master bond0
ip link set dev eth9 up
ip link set dev eth10 up

ip link set dev bond0 type bond lacp_rate fast
ip link set dev bond0 up