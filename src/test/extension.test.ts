import * as assert from 'assert';
import * as vscode from 'vscode';

const EXTENSION_ID = 'TopMarksDevelopment.top-marks-tab-workspaces';

suite('Extension', () => {
    test('Activates and registers every command it contributes', async () => {
        const extension = vscode.extensions.getExtension(EXTENSION_ID);

        assert.ok(extension, 'Extension should be discoverable in test host');
        await extension.activate();

        const contributed: { command: string }[] =
            extension.packageJSON.contributes.commands;
        const commands = await vscode.commands.getCommands(true);

        assert.ok(contributed.length > 0);
        for (const { command } of contributed) {
            assert.ok(
                commands.includes(command),
                `Expected command to be registered: ${command}`
            );
        }
    });

    test('Declares that it does not run in Restricted Mode', () => {
        const extension = vscode.extensions.getExtension(EXTENSION_ID);

        assert.deepStrictEqual(
            extension?.packageJSON.capabilities.untrustedWorkspaces,
            { supported: false }
        );
    });
});
