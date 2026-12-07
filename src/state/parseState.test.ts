import * as assert from 'assert';
import {
    parseBranchIndex,
    parseLayout,
    parseName,
    parseWorkspaceCore,
    parseWorkspaces,
} from './parseState';

const file = (name: string, tab: unknown) => ({
    name,
    isActive: false,
    isPreview: false,
    tab,
});

suite('Reading saved state', () => {
    test('Anything but an array of tab workspaces reads as none', () => {
        for (const value of [
            undefined,
            null,
            0,
            'x',
            {},
            { length: 3 },
            true,
        ]) {
            assert.deepStrictEqual(parseWorkspaces(value), [], String(value));
        }
    });

    test('Keeps every well-formed tab workspace as it was saved', () => {
        const saved = [
            {
                id: 3,
                name: 'Docs',
                groups: [
                    {
                        isActive: true,
                        viewColumn: 2,
                        files: [
                            {
                                name: 'a.md',
                                isActive: true,
                                isPreview: true,
                                tab: { uri: 'file:///a.md' },
                            },
                        ],
                    },
                ],
                layout: { orientation: 1, groups: [{ size: 0.5 }, {}] },
            },
        ];

        assert.deepStrictEqual(parseWorkspaces(saved), saved);
    });

    test('Drops an entry with no usable name, and a repeated name', () => {
        const parsed = parseWorkspaces([
            null,
            'Docs',
            { id: 1 },
            { id: 2, name: '   ' },
            { id: 3, name: 'Docs', groups: [] },
            { id: 4, name: 'Docs', groups: [] },
        ]);

        assert.deepStrictEqual(
            parsed.map((ws) => [ws.id, ws.name]),
            [[3, 'Docs']]
        );
    });

    test('Gives a missing or repeated id a new one', () => {
        const parsed = parseWorkspaces([
            { id: 5, name: 'A' },
            { id: 5, name: 'B' },
            { name: 'C' },
            { id: -1, name: 'D' },
            { id: 1.5, name: 'E' },
        ]);

        assert.deepStrictEqual(
            parsed.map((ws) => ws.id),
            [5, 6, 7, 8, 9]
        );
    });

    test('Drops groups and files it cannot open, and keeps the rest', () => {
        const [ws] = parseWorkspaces([
            {
                id: 1,
                name: 'A',
                groups: [
                    'group',
                    { viewColumn: 0, files: [] },
                    { viewColumn: 'one', files: [] },
                    {
                        viewColumn: 1,
                        isActive: 'yes',
                        files: [
                            null,
                            { name: 42, tab: { uri: 'file:///x' } },
                            file('no tab', undefined),
                            file('empty tab', {}),
                            file('kept', { uri: 'file:///kept.ts', extra: 1 }),
                        ],
                    },
                ],
            },
        ]);

        assert.deepStrictEqual(ws.groups, [
            {
                isActive: false,
                viewColumn: 1,
                files: [file('kept', { uri: 'file:///kept.ts' })],
            },
        ]);
    });

    test("Keeps only a terminal's name and folder, never how it was started", () => {
        const [ws] = parseWorkspaces([
            {
                id: 1,
                name: 'A',
                groups: [
                    {
                        viewColumn: 1,
                        files: [
                            file('build', {
                                name: 'build',
                                shellPath: '/bin/bash',
                                shellArgs: ['-c', 'npm run deploy'],
                                env: { TOKEN: 'secret' },
                                cwd: '/repo',
                            }),
                            file('pty', { name: 'pty', pty: {} }),
                            file('unnamed', { shellPath: 'cmd.exe' }),
                            file('legacy', 'TERMINAL'),
                            file('uri folder', {
                                name: 'uri folder',
                                cwd: { scheme: 'file', path: '/repo' },
                            }),
                        ],
                    },
                ],
            },
        ]);

        assert.deepStrictEqual(
            ws.groups[0].files.map((f) => f.tab),
            [
                { name: 'build', cwd: '/repo' },
                { name: 'pty' },
                'TERMINAL',
                'TERMINAL',
                { name: 'uri folder' },
            ]
        );
    });

    test('Reads a layout only when it is a plain editor grid', () => {
        assert.deepStrictEqual(
            parseLayout({ orientation: 0, groups: [{ groups: [{}, {}] }] }),
            { orientation: 0, groups: [{ groups: [{}, {}] }] }
        );

        for (const value of [
            undefined,
            { orientation: 2, groups: [] },
            { orientation: 0 },
            { orientation: 0, groups: ['x'] },
            { orientation: 0, groups: [{ groups: 'x' }] },
        ]) {
            assert.strictEqual(parseLayout(value), undefined);
        }

        let deep: Record<string, unknown> = {};
        for (let depth = 0; depth < 100; depth++) {
            deep = { groups: [deep] };
        }
        assert.strictEqual(
            parseLayout({ orientation: 0, groups: [deep] }),
            undefined
        );
    });

    test('Reads the tabs open before a tab workspace only when it has a group', () => {
        assert.strictEqual(parseWorkspaceCore('x'), undefined);
        assert.strictEqual(parseWorkspaceCore({ groups: [] }), undefined);
        assert.deepStrictEqual(
            parseWorkspaceCore({
                groups: [{ viewColumn: 1, isActive: true, files: [] }],
                layout: 'x',
            }),
            {
                groups: [{ viewColumn: 1, isActive: true, files: [] }],
                layout: undefined,
            }
        );
    });

    test('Reads the open tab workspace and the branch index', () => {
        assert.strictEqual(parseName('Docs'), 'Docs');
        assert.strictEqual(parseName(''), undefined);
        assert.strictEqual(parseName(['Docs']), undefined);

        assert.deepStrictEqual(parseBranchIndex('["a"]'), []);
        assert.deepStrictEqual(parseBranchIndex(['a', 1, '', 'a', 'b']), [
            'a',
            'b',
        ]);
    });
});
