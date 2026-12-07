import * as assert from 'assert';
import {
    buildCompositeKey,
    buildCompositeLabel,
    parseCompositeKey,
    createBranchContext,
    RepoBranch,
} from './BranchContext';

suite('BranchContext — pure functions', () => {
    // ── buildCompositeKey ──────────────────────────────────────────

    test('buildCompositeKey single entry round-trips', () => {
        const entries: RepoBranch[] = [
            { repoKey: 'file:///a', branch: 'main' },
        ];
        const key = buildCompositeKey(entries);
        assert.ok(typeof key === 'string');
        assert.ok(key.length > 0);
    });

    test('buildCompositeKey is stable regardless of input order', () => {
        const a = buildCompositeKey([
            { repoKey: 'file:///a', branch: 'main' },
            { repoKey: 'file:///b', branch: 'develop' },
        ]);
        const b = buildCompositeKey([
            { repoKey: 'file:///b', branch: 'develop' },
            { repoKey: 'file:///a', branch: 'main' },
        ]);
        assert.strictEqual(a, b, 'Key must be order-independent');
    });

    test('buildCompositeKey differs when branches differ', () => {
        const k1 = buildCompositeKey([
            { repoKey: 'file:///a', branch: 'main' },
        ]);
        const k2 = buildCompositeKey([
            { repoKey: 'file:///a', branch: 'develop' },
        ]);
        assert.notStrictEqual(k1, k2);
    });

    test('buildCompositeKey differs when repos differ', () => {
        const k1 = buildCompositeKey([
            { repoKey: 'file:///a', branch: 'main' },
        ]);
        const k2 = buildCompositeKey([
            { repoKey: 'file:///b', branch: 'main' },
        ]);
        assert.notStrictEqual(k1, k2);
    });

    // ── buildCompositeLabel ────────────────────────────────────────

    test('buildCompositeLabel single repo returns just the branch', () => {
        const label = buildCompositeLabel([
            { repoKey: 'file:///a', branch: 'main' },
        ]);
        assert.strictEqual(label, 'main');
    });

    test('buildCompositeLabel two repos joins branches with slash', () => {
        const label = buildCompositeLabel([
            { repoKey: 'file:///projectA', branch: 'branch-1' },
            { repoKey: 'file:///projectB', branch: 'branch-beta' },
        ]);
        // Sorted by repoKey: projectA < projectB
        assert.strictEqual(label, 'branch-1/branch-beta');
    });

    test('buildCompositeLabel is stable regardless of input order', () => {
        const l1 = buildCompositeLabel([
            { repoKey: 'file:///a', branch: 'main' },
            { repoKey: 'file:///b', branch: 'feat' },
        ]);
        const l2 = buildCompositeLabel([
            { repoKey: 'file:///b', branch: 'feat' },
            { repoKey: 'file:///a', branch: 'main' },
        ]);
        assert.strictEqual(l1, l2);
    });

    // ── parseCompositeKey ──────────────────────────────────────────

    test('parseCompositeKey single entry round-trips', () => {
        const entries: RepoBranch[] = [
            { repoKey: 'file:///a', branch: 'main' },
        ];
        const key = buildCompositeKey(entries);
        const parsed = parseCompositeKey(key);
        assert.strictEqual(parsed.length, 1);
        assert.strictEqual(parsed[0].repoKey, 'file:///a');
        assert.strictEqual(parsed[0].branch, 'main');
    });

    test('parseCompositeKey two entries round-trip with sort', () => {
        const entries: RepoBranch[] = [
            { repoKey: 'file:///a', branch: 'main' },
            { repoKey: 'file:///b', branch: 'develop' },
        ];
        const key = buildCompositeKey(entries);
        const parsed = parseCompositeKey(key);

        assert.strictEqual(parsed.length, 2);
        // Parsed entries are sorted by repoKey
        assert.strictEqual(parsed[0].repoKey, 'file:///a');
        assert.strictEqual(parsed[0].branch, 'main');
        assert.strictEqual(parsed[1].repoKey, 'file:///b');
        assert.strictEqual(parsed[1].branch, 'develop');
    });

    test('composite key with multiple repos produces correct label', () => {
        const ctx = createBranchContext([
            { repoKey: 'file:///projectA', branch: 'branch-1' },
            { repoKey: 'file:///projectB', branch: 'branch-beta' },
        ])!;
        // Repos sorted by URI: projectA < projectB
        assert.strictEqual(ctx.label, 'branch-1/branch-beta');

        // Reversed input order should produce the same key & label
        const reversed = createBranchContext([
            { repoKey: 'file:///projectB', branch: 'branch-beta' },
            { repoKey: 'file:///projectA', branch: 'branch-1' },
        ])!;
        assert.strictEqual(reversed.compositeKey, ctx.compositeKey);
        assert.strictEqual(reversed.label, ctx.label);
    });

    test('parseCompositeKey roundtrips correctly', () => {
        const entries: RepoBranch[] = [
            { repoKey: 'file:///a', branch: 'main' },
            { repoKey: 'file:///b', branch: 'develop' },
        ];
        const key = buildCompositeKey(entries);
        const parsed = parseCompositeKey(key);

        assert.strictEqual(parsed.length, 2);
        assert.strictEqual(parsed[0].repoKey, 'file:///a');
        assert.strictEqual(parsed[0].branch, 'main');
        assert.strictEqual(parsed[1].repoKey, 'file:///b');
        assert.strictEqual(parsed[1].branch, 'develop');
    });

    // ── createBranchContext ────────────────────────────────────────

    test('createBranchContext returns undefined for empty entries', () => {
        const ctx = createBranchContext([]);
        assert.strictEqual(ctx, undefined);
    });

    test('createBranchContext single repo has correct key and label', () => {
        const ctx = createBranchContext([
            { repoKey: 'file:///r', branch: 'main' },
        ])!;
        assert.ok(ctx);
        assert.strictEqual(ctx.label, 'main');
        // Key must parse back
        const parsed = parseCompositeKey(ctx.compositeKey);
        assert.strictEqual(parsed.length, 1);
        assert.strictEqual(parsed[0].branch, 'main');
    });

    test('createBranchContext two repos produce slash-joined label', () => {
        const ctx = createBranchContext([
            { repoKey: 'file:///a', branch: 'main' },
            { repoKey: 'file:///b', branch: 'feat' },
        ])!;
        // Sorted by repoKey: file:///a < file:///b → main/feat
        assert.strictEqual(ctx.label, 'main/feat');
    });

    test('createBranchContext is pure — original array is not mutated', () => {
        const entries: RepoBranch[] = [
            { repoKey: 'file:///b', branch: 'feat' },
            { repoKey: 'file:///a', branch: 'main' },
        ];
        const original = [...entries];
        createBranchContext(entries);
        assert.deepStrictEqual(
            entries,
            original,
            'Input array must not be mutated'
        );
    });
});
