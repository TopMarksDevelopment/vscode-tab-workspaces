// Packages the extension into `dist/`: one VSIX for every platform, as the extension has no native
// code and no runtime dependencies. vsce runs `vscode:prepublish` (clean, lint, bundle) first, so
// the VSIX holds a bundle built for it, and its package.json is the commit's own. Relative links in
// the README are made to point at this version's tag, so the Marketplace page shows the documents
// as they were released.
//
//   node .github/scripts/package-vsix.js <pre-release|release>

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const REPOSITORY =
    'https://github.com/TopMarksDevelopment/vscode-tab-workspaces';

/** The file vsce is asked to write. */
function vsixName(name, version) {
    return `${name}-${version}.vsix`;
}

function main() {
    const channel = process.argv[2];

    if (channel !== 'pre-release' && channel !== 'release') {
        throw new Error('Usage: package-vsix.js <pre-release|release>');
    }

    const manifest = JSON.parse(
        fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')
    );
    const dist = path.join(ROOT, 'dist');

    fs.rmSync(dist, { recursive: true, force: true });
    fs.mkdirSync(dist);

    // vsce's own script, run by this Node.js: the version the lockfile pins, and no shell
    execFileSync(
        process.execPath,
        [
            path.join(ROOT, 'node_modules', '@vscode', 'vsce', 'vsce'),
            'package',
            '--baseContentUrl',
            `${REPOSITORY}/blob/v${manifest.version}/`,
            '--baseImagesUrl',
            `${REPOSITORY}/raw/v${manifest.version}/`,
            ...(channel === 'pre-release' ? ['--pre-release'] : []),
            '--out',
            path.join(dist, vsixName(manifest.name, manifest.version)),
        ],
        { cwd: ROOT, stdio: 'inherit' }
    );
}

module.exports = { REPOSITORY, vsixName };

if (require.main === module) {
    try {
        main();
    } catch (error) {
        console.error(error instanceof Error ? error.message : error);
        process.exitCode = 1;
    }
}
