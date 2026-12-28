#!/bin/sh
# The official supervisor writes 0.0.0.0 to active.yaml. Override only the controller.
exec /usr/local/bin/tree3-mihomo -ext-ctl 127.0.0.1:9090 "$@"
