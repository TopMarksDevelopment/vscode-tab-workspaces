import * as assert from 'assert';
import * as vscode from 'vscode';
import {
    DELETED_FILE_SCHEME,
    deletedFileText,
    deletedFileUri,
    restoreAction,
} from './WorkspaceActions';
import { WorkspaceFile } from '../types/WorkspaceFile';
import { WorkspaceTab } from '../types/WorkspaceTab';

function file(tab: WorkspaceTab, name = 'tab'): WorkspaceFile {
    return { name, isActive: true, isPreview: false, tab };
}

/** A command's arguments, with each URI as its string so they compare. */
function plain(args: unknown[]): unknown[] {
    return args.map((arg) =>
        arg instanceof vscode.Uri ? arg.toString() : arg
    );
}

suite('Opening a saved tab again', () => {
    const options = {
        preview: false,
        preserveFocus: false,
        viewColumn: vscode.ViewColumn.Two,
    };

    test('Opens a text file in its column', () => {
        const action = restoreAction(
            file({ uri: 'file:///repo/a.ts' }, 'a.ts'),
            vscode.ViewColumn.Two
        );

        assert.ok(action?.kind === 'command');
        assert.strictEqual(action.command, 'vscode.open');
        assert.deepStrictEqual(plain(action.args), [
            'file:///repo/a.ts',
            options,
            'a.ts',
        ]);
    });

    test('Opens a custom editor or a notebook with the editor it was in', () => {
        for (const tab of [
            {
                uri: 'file:///repo/a.png',
                viewType: 'imagePreview.previewEditor',
            },
            { uri: 'file:///repo/a.ipynb', notebookType: 'jupyter-notebook' },
        ]) {
            const action = restoreAction(file(tab), vscode.ViewColumn.Two);

            assert.ok(action?.kind === 'command');
            assert.strictEqual(action.command, 'vscode.openWith');
            assert.deepStrictEqual(plain(action.args), [
                tab.uri,
                'viewType' in tab ? tab.viewType : tab.notebookType,
                options,
            ]);
        }
    });

    test('Opens a diff of the two files it compared', () => {
        const action = restoreAction(
            file(
                {
                    original: 'git:/repo/a.ts?ref',
                    modified: 'file:///repo/a.ts',
                    notebookType: 'jupyter-notebook',
                },
                'a.ts (Working Tree)'
            ),
            vscode.ViewColumn.Two
        );

        assert.ok(action?.kind === 'command');
        assert.strictEqual(action.command, 'vscode.diff');
        assert.deepStrictEqual(plain(action.args), [
            'git:/repo/a.ts?ref',
            'file:///repo/a.ts',
            'a.ts (Working Tree)',
            options,
        ]);
    });

    test('Opens a page saying a deleted file was deleted', () => {
        const action = restoreAction(
            file({ uri: 'file:///repo/gone.ts', viewType: 'tw_deleted-file' }),
            vscode.ViewColumn.Two
        );

        assert.ok(action?.kind === 'command');
        assert.strictEqual(action.command, 'vscode.open');

        const page = action.args[0] as vscode.Uri;
        assert.strictEqual(page.scheme, DELETED_FILE_SCHEME);
        assert.match(
            deletedFileText(page),
            new RegExp(
                vscode.Uri.parse('file:///repo/gone.ts').fsPath.replace(
                    /\\/g,
                    '\\\\'
                )
            )
        );
        assert.strictEqual(
            deletedFileUri('file:///repo/gone.ts').toString(),
            page.toString()
        );
    });

    test('Starts a terminal with the default shell, in its folder, and never a saved command', () => {
        const legacy = {
            name: 'build',
            cwd: '/repo',
            shellPath: '/bin/bash',
            shellArgs: ['-c', 'npm run deploy'],
            env: { TOKEN: 'x' },
        } as unknown as WorkspaceTab;

        for (const [tab, cwd] of [
            ['TERMINAL', undefined],
            [{ name: 'build' }, undefined],
            [{ name: 'build', cwd: '/repo' }, '/repo'],
            [legacy, '/repo'],
        ] as [WorkspaceTab, string | undefined][]) {
            const action = restoreAction(
                file(tab, 'build'),
                vscode.ViewColumn.Two
            );

            assert.ok(action?.kind === 'terminal');
            assert.deepStrictEqual(action.options, {
                name: 'build',
                location: { viewColumn: vscode.ViewColumn.Two },
                ...(cwd ? { cwd } : {}),
            });
        }
    });

    test('Opens nothing for a tab it cannot reopen', () => {
        assert.strictEqual(
            restoreAction(file({ viewType: 'markdown.preview' }), 1),
            undefined
        );
    });
});
