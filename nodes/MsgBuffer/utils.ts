import { createClient } from 'redis';
import { RedisClient, RedisCredential } from './type';

export function setupRedisClient(credentials: RedisCredential): RedisClient {
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const socketConfig: any = {
		host: credentials.host,
		port: credentials.port,
		tls: credentials.ssl === true,
		connectTimeout: 10000,
		reconnectStrategy: (retries: number) => {
			// Retry for ~15min
			if (retries >= 10) {
				return false;
			}

			const jitter = Math.floor(Math.random() * 1000);
			const delay = Math.pow(2, retries) * 1000;

			return delay + jitter;
		},
	};

	// If SSL is enabled and TLS verification should be disabled
	if (credentials.ssl === true && credentials.disableTlsVerification === true) {
		socketConfig.rejectUnauthorized = false;
	}

	const client = createClient({
		socket: socketConfig,
		database: credentials.database,
		username: credentials.user ?? undefined,
		password: credentials.password ?? undefined,
	});

	client.on('error', () => {
		// intentionally ignored,required for reconnectStrategy to function, error will be caught by try catch
		// https://github.com/redis/node-redis/blob/a64134c55f550f2f102a0f512218bc11717a5e16/README.md?plain=1#L298
	});

	return client;
}
