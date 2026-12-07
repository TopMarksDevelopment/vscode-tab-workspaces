/**
 * Text from outside the extension (a branch name, a tab workspace's name) made safe to put in a
 * notification. VS Code turns `[label](command:…)` in a notification's message into a link that
 * runs the command, and a branch name can come from a repository someone else made. A space
 * between `]` and `(` keeps the text readable and stops it being read as a link.
 */
export function plainText(text: string): string {
    return text.replace(/\]\(/g, '] (');
}
