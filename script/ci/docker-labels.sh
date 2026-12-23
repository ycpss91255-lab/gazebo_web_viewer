docker_labels=(--label "owner=${VIEWER_E2E_OWNER:-$1}")
read -r -a extra_labels <<< "${VIEWER_E2E_LABELS:-}"
for label in "${extra_labels[@]}"; do
  docker_labels+=(--label "$label")
done
