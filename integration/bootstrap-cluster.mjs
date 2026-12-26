import { connect } from "virtax";

// Idempotent cluster bootstrap for the Counterpoint integration layer.
// It creates only the named network and the Node boot disk. It does not
// create machines, capture points, or touch secrets. The host service is
// declared separately in cluster.toml by scripts/install.sh because only
// the cluster operator can change cluster configuration.
const networkName = process.env.COUNTERPOINT_NETWORK ?? "counterpoint";
const diskName = process.env.COUNTERPOINT_NODE_DISK ?? "counterpoint-node";
const nodeImage = process.env.COUNTERPOINT_NODE_IMAGE ?? "docker.io/library/node:22-bookworm-slim";

if (process.argv.includes("--check")) {
  console.log(JSON.stringify({
    ok: true,
    mode: "check",
    networkName,
    diskName,
    nodeImage,
    sdk: "virtax@0.1.21",
  }, null, 2));
  process.exit(0);
}

const client = await connect();
try {
  const networks = await client.network.list();
  let network = networks.find((n) => n.name === networkName);
  if (!network) network = await client.network.create({ name: networkName });

  const disks = await client.disk.list();
  let disk = disks.find((d) => d.name === diskName);
  if (!disk) {
    disk = await client.disk.fromImage(nodeImage, { name: diskName }, { wait: true });
  } else if (!disk.ready) {
    disk = await client.waitForReady(disk);
  }

  const hostServices = await client.hostService.list();
  console.log(JSON.stringify({
    ok: true,
    network: { id: network.id, name: network.name },
    nodeDisk: { id: disk.id, name: disk.name, ready: disk.ready },
    hostServicePresent: hostServices.some((s) => s.name === "counterpoint-proxy"),
  }, null, 2));
} finally {
  await client.close();
}
