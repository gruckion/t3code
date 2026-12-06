/**
 * Read-aloud ids for files read from their Markdown preview. Reply ids are `<thread>:<message>`,
 * and a thread key never starts with this prefix.
 */
const FILE_PREFIX = "file\0";

export const fileReadAloudId = (environmentId: string, cwd: string, relativePath: string) =>
  `${FILE_PREFIX}${environmentId}\0${cwd}\0${relativePath}`;

export const isFileReadAloudId = (id: string) => id.startsWith(FILE_PREFIX);
