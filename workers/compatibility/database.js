import { AsyncLocalStorage } from "node:async_hooks";
import { PrismaD1 } from "@prisma/adapter-d1";
import { PrismaClient } from "../../src/generated/d1/client.ts";

const context = new AsyncLocalStorage();
export function withDatabase(binding, callback) {
	const client = new PrismaClient({ adapter: new PrismaD1(binding) });
	return context.run(client, callback);
}

// Existing repositories resolve the client from the current request, not global I/O state.
export const prisma = new Proxy({}, {
	get(target, property) {
		const client = context.getStore();
		if (!client) throw new Error("D1 access requires a request context.");
		const value = client[property];
		return typeof value === "function" ? value.bind(client) : value;
	},
});
