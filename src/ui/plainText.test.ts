import * as assert from 'assert';
import { plainText } from './plainText';

suite('Plain text in notifications', () => {
    test('Breaks every markdown link, and leaves other text alone', () => {
        assert.strictEqual(
            plainText('a[b](command:x) [c](https://d)'),
            'a[b] (command:x) [c] (https://d)'
        );
        assert.strictEqual(
            plainText('feature/[WIP] (draft)'),
            'feature/[WIP] (draft)'
        );
    });
});
