type CommandEntry = {
  key: string;
  description: string;
};

type ParsedCommand = {
  name: string;
  key: string;
  description: string;
};

export function parseCommands(commands: Record<string, CommandEntry>): ParsedCommand[] {
  return Object.entries(commands).map(([name, details]) => ({
    name,
    key: details.key,
    description: details.description,
  }));
}
