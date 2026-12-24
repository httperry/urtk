declare module 'node:fs' {
	export function existsSync(path: string): boolean;
	export function readdirSync(path: string): string[];
}

declare module 'node:os' {
	export function homedir(): string;
}

declare module 'node:dns/promises' {
	export function lookup(hostname: string, options: { all: true }): Promise<Array<{ address: string }>>;
}

declare module 'node:net' {
	const net: {
		isIP(input: string): number;
		isIPv4(input: string): boolean;
		isIPv6(input: string): boolean;
	};
	export default net;
}

declare module 'node:path' {
	const path: {
		join(...paths: string[]): string;
	};
	export default path;
}
