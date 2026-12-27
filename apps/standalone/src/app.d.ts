import type { HostSessionUser } from '$lib/server/connector';

declare global {
	namespace App {
		interface Locals {
			reviewer: HostSessionUser | null;
			isMockDev: boolean;
		}
	}
}

export {};
