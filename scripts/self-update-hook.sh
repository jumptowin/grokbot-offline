#!/bin/sh
# Optional code hook for self-update.yml.
# Disabled unless the workflow input enable_ai_coder is true.
# This file does not call any paid or remote model. Replace the body
# with an offline step if you have one; otherwise it only records the request.
echo "Hook de código sin servicio pago. No se modifica el árbol."
echo "Pedido: ${1:-}"
exit 0
