import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as zlib from 'zlib';

const ROOT = path.resolve(__dirname, '..', '..');
const WORKFLOWS = path.join(ROOT, '.github', 'workflows');

/** A text file, with Windows line endings (from a Windows checkout) made Unix. */
function readText(file: string): string {
    return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

const workflows = fs
    .readdirSync(WORKFLOWS)
    .filter((name) => /\.ya?ml$/.test(name))
    .map((name) => ({
        name,
        text: readText(path.join(WORKFLOWS, name)),
    }));

/** A script under `.github/scripts/`, which is CommonJS and has no types. */
function script<T>(file: string): T {
    return module.require(path.join(ROOT, '.github', 'scripts', file)) as T;
}

/** The text of each job under `jobs:`, by the id it is given at four spaces of indent. */
function jobsOf(text: string): Map<string, string> {
    const body = text.slice(text.indexOf('\njobs:\n') + '\njobs:\n'.length);
    const starts = [...body.matchAll(/^ {4}([A-Za-z0-9_-]+):\s*$/gm)];
    const jobs = new Map<string, string>();

    starts.forEach((start, index) => {
        jobs.set(
            start[1],
            body.slice(start.index, starts[index + 1]?.index ?? body.length)
        );
    });

    return jobs;
}

function job(workflow: string, id: string): string {
    const found = workflows.find(({ name }) => name === workflow);
    assert.ok(found, workflow);
    const text = jobsOf(found.text).get(id);
    assert.ok(text, `${workflow}: ${id}`);

    return text;
}

/** The line, outside comments, where a command first appears; -1 if it does not. */
function lineOf(text: string, command: RegExp): number {
    return text
        .split('\n')
        .findIndex((line) => !/^\s*#/.test(line) && command.test(line));
}

suite('GitHub workflows', () => {
    test('Use each action by its commit, with its version beside it', () => {
        for (const { name, text } of workflows) {
            for (const [, action, rest] of text.matchAll(
                /^\s*(?:-\s+)?uses:\s*(\S+)(.*)$/gm
            )) {
                assert.match(
                    action,
                    /^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/,
                    `${name}: ${action}`
                );
                assert.match(
                    rest,
                    /^\s+#\s*v\d+(?:\.\d+)*\s*$/,
                    `${name}: ${action}`
                );
            }
        }
    });

    test('Give the token read access by default, and no pull_request_target', () => {
        for (const { name, text } of workflows) {
            assert.match(text, /^permissions:\n {4}contents: read\n/m, name);
            assert.doesNotMatch(text, /pull_request_target/, name);
        }
    });

    test('Give every job a time limit', () => {
        for (const { name, text } of workflows) {
            const jobs = jobsOf(text);
            assert.ok(jobs.size > 0, name);

            for (const [id, body] of jobs) {
                assert.match(
                    body,
                    /^ {8}timeout-minutes: \d+\s*$/m,
                    `${name}: ${id}`
                );
            }
        }
    });

    test('Install dependencies without running their install scripts', () => {
        for (const { name, text } of workflows) {
            for (const [command] of text.matchAll(
                /npm (?:ci|install|i)\b.*$/gm
            )) {
                assert.match(
                    command,
                    /--ignore-scripts/,
                    `${name}: ${command}`
                );
            }
        }
    });

    test('Store no publishing credential, and let one job ask for an OIDC token', () => {
        for (const { name, text } of workflows) {
            assert.doesNotMatch(
                text,
                /secrets\.|VSCE_PAT|OVSX_PAT|--pat\b|--azure-credential/,
                name
            );
            assert.doesNotMatch(
                text.slice(0, text.indexOf('\njobs:\n')),
                /id-token/,
                name
            );
        }

        const holders = workflows.flatMap(({ name, text }) =>
            [...jobsOf(text)]
                .filter(([, body]) => /id-token/.test(body))
                .map(([id]) => `${name}: ${id}`)
        );
        assert.deepStrictEqual(holders, ['publish.yml: publish']);

        const publish = job('publish.yml', 'publish');
        assert.match(
            publish,
            /^ {8}permissions:\n {12}contents: read\n {12}id-token: write\n/m
        );
        assert.match(publish, /^ {8}environment: marketplace\s*$/m);
        assert.match(publish, /^ {8}needs: build\s*$/m);
        assert.match(publish, /^ {8}if: github\.event_name == 'release'\s*$/m);
        assert.match(publish, /persist-credentials: false/);
        // It builds, tests and packages nothing: the build job did, without a token
        assert.doesNotMatch(
            publish,
            /npm (?:run|test)\b|xvfb|package-vsix|release-check/
        );
    });

    test('Let no job of Publish write to the repository or restore a cache', () => {
        const publish = workflows.find(({ name }) => name === 'publish.yml');
        assert.ok(publish);
        assert.doesNotMatch(
            publish.text,
            /contents:\s*write|actions\/cache\b|^\s+cache:/m
        );

        for (const [step] of publish.text.matchAll(
            /uses: actions\/setup-node@[\s\S]*?(?=\n {12}- |$)/g
        )) {
            assert.match(step, /package-manager-cache: false/);
        }
    });

    test('Check the release before anything is installed, and scan the tree before it is built', () => {
        const build = job('publish.yml', 'build');
        const install = lineOf(build, /npm ci\b/);

        assert.ok(
            lineOf(build, /node \.github\/scripts\/release-check\.js/) >= 0
        );
        assert.ok(lineOf(build, /release-check\.js/) < install);
        assert.ok(
            lineOf(build, /gitleaks dir\b/) >
                lineOf(build, /install-gitleaks\.sh/)
        );
        assert.ok(lineOf(build, /gitleaks dir\b/) < install);
        assert.match(build, /fetch-depth: 0/);
        assert.match(
            build,
            /RELEASE_PRERELEASE:.*github\.event\.release\.prerelease/
        );
    });

    test('Check every VSIX before the first is published, and publish by OIDC alone', () => {
        const publish = job('publish.yml', 'publish');
        const check = lineOf(publish, /node \.github\/scripts\/check-vsix\.js/);

        assert.ok(check > lineOf(publish, /download-artifact/));
        assert.ok(lineOf(publish, /vsce publish/) > check);
        assert.ok(lineOf(publish, /ovsx publish/) > check);

        for (const { name, text } of workflows) {
            const code = text
                .split('\n')
                .filter((line) => !/^\s*#/.test(line))
                .join('\n');

            for (const [command] of code.matchAll(/vsce publish\b.*$/gm)) {
                assert.match(command, /^vsce publish --oidc\b/, name);
            }
            for (const [command] of code.matchAll(/ovsx publish\b.*$/gm)) {
                assert.match(
                    command,
                    /^ovsx publish --trusted-publishing\b/,
                    name
                );
            }
        }
    });

    test('Scan every commit CI is given for secrets, with gitleaks checked by its hash', () => {
        const linux = job('ci.yml', 'linux');

        assert.ok(
            lineOf(linux, /gitleaks git\b/) >
                lineOf(linux, /install-gitleaks\.sh/)
        );
        assert.match(linux, /--log-opts="\$BASE\.\.HEAD"/);
        assert.match(linux, /fetch-depth: 0/);

        for (const { name, text } of workflows) {
            for (const [command] of text.matchAll(
                /gitleaks (?:git|dir)\b.*$/gm
            )) {
                assert.match(command, /--config \.gitleaks\.toml/, name);
                assert.match(command, /--redact\b/, name);
                assert.match(command, /--exit-code 1\b/, name);
            }
        }

        const installer = readText(
            path.join(ROOT, '.github', 'scripts', 'install-gitleaks.sh')
        );
        assert.match(installer, /^VERSION=\d+\.\d+\.\d+$/m);
        assert.match(installer, /^SHA256=[0-9a-f]{64}$/m);
        assert.ok(
            installer.indexOf('sha256sum --check') < installer.indexOf('tar ')
        );

        const config = readText(path.join(ROOT, '.gitleaks.toml'));
        assert.match(config, /^useDefault = true$/m);
        assert.doesNotMatch(config, /disabledRules|^\s*\[\[rules\]\]/m);
        assert.ok(!fs.existsSync(path.join(ROOT, '.gitleaksignore')));
    });

    test('Require one check, which every other CI job feeds', () => {
        const jobs = jobsOf(
            workflows.find(({ name }) => name === 'ci.yml')!.text
        );
        const passed = job('ci.yml', 'passed');

        assert.match(passed, /^ {8}name: all checks passed\s*$/m);
        assert.match(passed, /^ {8}if: always\(\)\s*$/m);

        for (const id of jobs.keys()) {
            if (id !== 'passed') {
                assert.match(passed, new RegExp(`^ {12}- ${id}$`, 'm'), id);
            }
        }
    });
});

suite('Release check', () => {
    const { channelOf, releaseProblems } = script<{
        channelOf: (version: string) => string;
        releaseProblems: (release: {
            version: string;
            tag: string;
            prerelease: string;
            onBranch: (branch: string) => boolean;
        }) => string[];
    }>('release-check.js');

    test('An odd minor is a pre-release and an even minor a release', () => {
        assert.strictEqual(channelOf('0.1.0'), 'pre-release');
        assert.strictEqual(channelOf('0.2.0'), 'release');
        assert.strictEqual(channelOf('10.0.3'), 'release');
    });

    test('Refuses a version the Marketplace does not take', () => {
        for (const version of [
            '0.1',
            '0.1.0-rc.1',
            '00.1.0',
            '0.01.0',
            'v0.1.0',
        ]) {
            assert.throws(() => channelOf(version), version);
        }
    });

    test('The version in package.json is one the Marketplace takes', () => {
        const { version } = JSON.parse(
            readText(path.join(ROOT, 'package.json'))
        );
        assert.doesNotThrow(() => channelOf(version));
    });

    test('Passes a release that matches its version, flag and branch', () => {
        for (const [version, prerelease] of [
            ['0.1.0', 'true'],
            ['0.2.0', 'false'],
        ]) {
            assert.deepStrictEqual(
                releaseProblems({
                    version,
                    tag: `v${version}`,
                    prerelease,
                    onBranch: (branch) => branch === 'main',
                }),
                []
            );
        }
    });

    test('Reports every way a release disagrees with its commit', () => {
        const problems = releaseProblems({
            version: '0.1.1',
            tag: 'v0.1.0',
            prerelease: 'false',
            onBranch: () => false,
        });

        assert.strictEqual(problems.length, 3, problems.join('\n'));
        assert.match(problems[0], /tagged "v0\.1\.0"/);
        assert.match(problems[1], /not marked as a pre-release/);
        assert.match(problems[2], /published from main/);
    });

    test('Refuses a pre-release flag that is not true or false', () => {
        const problems = releaseProblems({
            version: '0.2.0',
            tag: 'v0.2.0',
            prerelease: '',
            onBranch: () => true,
        });

        assert.strictEqual(problems.length, 1);
        assert.match(problems[0], /must be true or false/);
    });
});

/** A ZIP archive of stored entries, written as vsce's would be read. */
function zip(entries: [string, string][]): Buffer {
    const locals: Buffer[] = [];
    const directory: Buffer[] = [];
    let offset = 0;

    for (const [name, text] of entries) {
        const data = Buffer.from(text);
        const nameBytes = Buffer.from(name);
        const crc = zlib.crc32(data);
        const local = Buffer.alloc(30);

        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt32LE(crc, 14);
        local.writeUInt32LE(data.length, 18);
        local.writeUInt32LE(data.length, 22);
        local.writeUInt16LE(nameBytes.length, 26);

        const central = Buffer.alloc(46);

        central.writeUInt32LE(0x02014b50, 0);
        central.writeUInt32LE(crc, 16);
        central.writeUInt32LE(data.length, 20);
        central.writeUInt32LE(data.length, 24);
        central.writeUInt16LE(nameBytes.length, 28);
        central.writeUInt32LE(offset, 42);

        locals.push(local, nameBytes, data);
        directory.push(central, nameBytes);
        offset += 30 + nameBytes.length + data.length;
    }

    const size = directory.reduce((total, part) => total + part.length, 0);
    const end = Buffer.alloc(22);

    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(size, 12);
    end.writeUInt32LE(offset, 16);

    return Buffer.concat([...locals, ...directory, end]);
}

suite('VSIX check', () => {
    const { checkFiles, SHIPPED } = script<{
        SHIPPED: string[];
        checkFiles: (input: {
            channel: string;
            manifest: { publisher: string; name: string; version: string };
            files: Map<string, Buffer>;
        }) => string[];
    }>('check-vsix.js');
    const manifest = {
        publisher: 'TopMarksDevelopment',
        name: 'top-marks-tab-workspaces',
        version: '0.1.0',
    };
    const FILE = 'top-marks-tab-workspaces-0.1.0.vsix';

    function vsix(options: {
        target?: string;
        preRelease?: boolean;
        id?: string;
        version?: string;
        extra?: string[];
        without?: string;
    }): Buffer {
        const target = options.target
            ? ` TargetPlatform="${options.target}"`
            : '';
        const flag = options.preRelease
            ? '<Property Id="Microsoft.VisualStudio.Code.PreRelease" Value="true" />'
            : '';
        const id = options.id ?? manifest.name;
        const version = options.version ?? manifest.version;
        const contents: Record<string, string> = {
            'extension.vsixmanifest':
                `<?xml version="1.0" encoding="utf-8"?><PackageManifest><Metadata>` +
                `<Identity Language="en-US" Id="${id}" Version="${version}" Publisher="${manifest.publisher}"${target}/>` +
                `<Properties>${flag}</Properties></Metadata></PackageManifest>`,
            'extension/package.json': JSON.stringify({
                ...manifest,
                name: id,
                version,
            }),
        };

        return zip(
            [...SHIPPED, ...(options.extra ?? [])]
                .filter((name) => name !== options.without)
                .map((name) => [name, contents[name] ?? ''])
        );
    }

    test('Passes exactly the file the commit packages, on its channel', () => {
        assert.deepStrictEqual(
            checkFiles({
                channel: 'pre-release',
                manifest,
                files: new Map([[FILE, vsix({ preRelease: true })]]),
            }),
            []
        );
    });

    test('Refuses a file on the other channel', () => {
        const problems = checkFiles({
            channel: 'release',
            manifest,
            files: new Map([[FILE, vsix({ preRelease: true })]]),
        });

        assert.strictEqual(problems.length, 1);
        assert.match(problems[0], /pre-release flag true/);
    });

    test('Refuses a missing file, an extra file and another extension', () => {
        const problems = checkFiles({
            channel: 'pre-release',
            manifest,
            files: new Map([
                ['other-0.1.0.vsix', vsix({ preRelease: true, id: 'other' })],
            ]),
        }).join('\n');

        assert.match(
            problems,
            /did not make top-marks-tab-workspaces-0\.1\.0\.vsix/
        );
        assert.match(
            problems,
            /other-0\.1\.0\.vsix is not a file this commit packages/
        );
    });

    test('Refuses a file naming another extension, version or platform', () => {
        const problems = checkFiles({
            channel: 'pre-release',
            manifest,
            files: new Map([
                [
                    FILE,
                    vsix({
                        preRelease: true,
                        id: 'other',
                        version: '0.1.1',
                        target: 'linux-x64',
                    }),
                ],
            ]),
        }).join('\n');

        assert.match(problems, /package\.json name "other"/);
        assert.match(problems, /manifest Id "other"/);
        assert.match(problems, /manifest Version "0\.1\.1"/);
        assert.match(problems, /manifest TargetPlatform "linux-x64"/);
    });

    test('Refuses a file holding more, or less, than the extension ships', () => {
        const problems = checkFiles({
            channel: 'pre-release',
            manifest,
            files: new Map([
                [
                    FILE,
                    vsix({
                        preRelease: true,
                        extra: [
                            'extension/out/extension.js.map',
                            'extension/src/extension.ts',
                        ],
                        without: 'extension/docs/settings.md',
                    }),
                ],
            ]),
        }).join('\n');

        assert.match(
            problems,
            /holds extension\/out\/extension\.js\.map, which is not shipped/
        );
        assert.match(
            problems,
            /holds extension\/src\/extension\.ts, which is not shipped/
        );
        assert.match(problems, /does not hold extension\/docs\/settings\.md/);
    });

    test('Refuses an archive that is not a plain ZIP', () => {
        const archive = vsix({ preRelease: true });

        assert.match(
            checkFiles({
                channel: 'pre-release',
                manifest,
                files: new Map([
                    [FILE, archive.subarray(0, archive.length - 4)],
                ]),
            }).join('\n'),
            /could not be read: it is not a plain ZIP/
        );
    });

    test('Ships every file .vscodeignore lets in, and nothing else', () => {
        const allowed = readText(path.join(ROOT, '.vscodeignore'))
            .split('\n')
            .filter((line) => line.startsWith('!'))
            .map((line) => line.slice(1));
        const renamed: Record<string, string> = {
            'README.md': 'readme.md',
            'CHANGELOG.md': 'changelog.md',
            LICENSE: 'LICENSE.txt',
        };

        assert.deepStrictEqual(
            SHIPPED.filter((name) => name.startsWith('extension/')).sort(),
            allowed.map((file) => `extension/${renamed[file] ?? file}`).sort()
        );
    });
});
