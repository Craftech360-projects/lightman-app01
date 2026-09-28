# Server Installers (Air-Gapped LAN)

These files are served at `http://SERVER:3401/installers/` for offline device setup.
They are NOT checked into git (*.msi is gitignored).

## Required Files

Download these once on a machine with internet, then copy to this directory on the server.

### 1. Node.js v20 (Windows x64)
```
https://nodejs.org/dist/v20.18.0/node-v20.18.0-x64.msi
```
Save as: `node.msi`

### 2. Chrome Enterprise (Windows x64)
```
https://dl.google.com/dl/chrome/install/googlechromestandaloneenterprise64.msi
```
Save as: `chrome.msi`

### 3. OpenSSH (optional)
Already available at `server/storage/openssh.msi` — served automatically at `/installers/openssh.msi`.

## Copy to Server

```bash
scp node.msi chrome.msi wipro@100.124.40.69:/home/wipro/lightman-app01/server/installers/
```

## Verify

```bash
curl -I http://192.168.10.100:3401/installers/node.msi
curl -I http://192.168.10.100:3401/installers/chrome.msi
```

Both should return `200 OK`.
