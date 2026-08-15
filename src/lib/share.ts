import type { Config } from './types';
import { defaultConfig } from './types';
import { loadConfig, saveConfig } from './config';

const PREFIX = '#p=';
const MAX_LENGTH = 200_000;

export interface Program {
	code: string;
	config: Config;
}

/** Packs a program and its settings into the part of the address after the #. */
export function toHash({ code, config }: Program): string {
	const saved = saveConfig(config);
	const usual = saveConfig(defaultConfig());
	const changed = Object.entries(saved).filter(
		([key, value]) => JSON.stringify(value) !== JSON.stringify(usual[key as keyof typeof usual])
	);
	const json = JSON.stringify({ code, ...Object.fromEntries(changed) });
	const bytes = new TextEncoder().encode(json);
	const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');
	return PREFIX + btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Returns null if the address holds no program, or a damaged one. */
export function fromHash(hash: string): Program | null {
	if (!hash.startsWith(PREFIX) || hash.length > MAX_LENGTH) return null;
	try {
		const base64 = hash.slice(PREFIX.length).replace(/-/g, '+').replace(/_/g, '/');
		const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
		const { code, ...config } = JSON.parse(new TextDecoder().decode(bytes));
		return typeof code === 'string' ? { code, config: loadConfig(config) } : null;
	} catch {
		return null;
	}
}
