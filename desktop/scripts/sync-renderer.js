const fs = require('fs');
const path = require('path');

const src = path.join(__dirname, '..', '..', 'app', 'dist');
const dest = path.join(__dirname, '..', 'renderer');

if (!fs.existsSync(src)) {
  console.error('app/dist 不存在，先构建 Web：cd app && npm run build');
  process.exit(1);
}

fs.rmSync(dest, { recursive: true, force: true });
fs.mkdirSync(dest, { recursive: true });
fs.cpSync(src, dest, { recursive: true });
console.log('renderer synced ->', dest);
