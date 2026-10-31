#!/bin/bash
# Run in an authenticated Cloud Shell. Default mode is a read-only preflight.
set -euo pipefail
TREK_PROJECT=tarot-501513
TREK_ZONE=us-west1-b
TREK_REGION=us-west1
TREK_VM=trek-osaka
TREK_NETWORK=trek-osaka-network
TREK_SUBNET=trek-osaka-us-west1
TREK_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)

gcloud projects describe "$TREK_PROJECT" --format='table(projectId,lifecycleState)'
gcloud billing projects describe "$TREK_PROJECT" --format='table(projectId,billingEnabled)'
gcloud compute instances list --project="$TREK_PROJECT" --format='table(name,zone.basename(),machineType.basename(),status)'
gcloud compute disks list --project="$TREK_PROJECT" --format='table(name,zone.basename(),sizeGb,type.basename(),status)'

if [ "${1:-}" != --apply ]; then
  printf '\nPreflight only. No resource was created. Review README.md before --apply.\n'
  exit 0
fi
if gcloud compute instances describe "$TREK_VM" --project="$TREK_PROJECT" --zone="$TREK_ZONE" >/dev/null 2>&1; then
  printf 'Refusing to replace an existing VM.\n' >&2
  exit 1
fi
# Dedicated networking leaves the project's other services alone. No web
# ingress is opened here. The HTTPS ingress is a separate reviewed action.
gcloud compute networks create "$TREK_NETWORK" --project="$TREK_PROJECT" --subnet-mode=custom --bgp-routing-mode=regional
gcloud compute networks subnets create "$TREK_SUBNET" --project="$TREK_PROJECT" --network="$TREK_NETWORK" --region="$TREK_REGION" --range=10.91.0.0/24
gcloud compute firewall-rules create trek-osaka-iap-ssh --project="$TREK_PROJECT" --network="$TREK_NETWORK" --direction=INGRESS --action=ALLOW --rules=tcp:22 --source-ranges=35.235.240.0/20 --target-tags=trek-osaka
gcloud compute instances create "$TREK_VM" \
  --project="$TREK_PROJECT" --zone="$TREK_ZONE" \
  --machine-type=e2-micro --provisioning-model=STANDARD \
  --image-family=debian-12 --image-project=debian-cloud \
  --boot-disk-type=pd-standard --boot-disk-size=30GB \
  --no-boot-disk-auto-delete --deletion-protection \
  --subnet="$TREK_SUBNET" --network-tier=STANDARD \
  --no-service-account --no-scopes \
  --tags=trek-osaka --labels=app=trek-osaka,environment=personal \
  --metadata=enable-oslogin=TRUE,block-project-ssh-keys=TRUE \
  --shielded-secure-boot --shielded-vtpm --shielded-integrity-monitoring \
  --metadata-from-file="startup-script=$TREK_DIR/startup.sh"
