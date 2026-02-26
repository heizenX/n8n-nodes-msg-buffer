/* eslint-disable @n8n/community-nodes/no-credential-reuse */
/* eslint-disable n8n-nodes-base/node-class-description-credentials-name-unsuffixed */
import type {
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import type { RedisCredential, BufferState } from './type';

import { setupRedisClient } from './utils';

export class MsgBuffer implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Msg Buffer',
		name: 'msgBuffer',
		usableAsTool: undefined,
		icon: 'file:msgbuffer.svg',
		group: ['transform'],
		version: 1,
		description:
			'Node that queues incoming string data and outputs it all at once after a defined time has passed',
		defaults: {
			name: 'Msg Buffer',
		},
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main, NodeConnectionTypes.Main],
		outputNames: ['Ready', 'Discarded'],
		credentials: [
			{
				name: 'redis',
				required: true,
			},
		],
		properties: [
			{
				displayName: 'Session Key',
				name: 'sessionkey',
				type: 'string',
				required: true,
				default: '',
				placeholder: '11b0de85-babd-43ac-b1a2-b65c766597a1',
				description: 'Unique identifier for a set of messages',
			},
			{
				displayName: 'Content',
				name: 'content',
				type: 'string',
				default: '',
				placeholder: 'Any string',
				description: 'Any data of type string',
			},
			{
				displayName: 'Wait Amount',
				name: 'amount',
				type: 'number',
				typeOptions: {
					minValue: 0,
					numberPrecision: 2,
				},
				default: 0,
				description: 'Time to wait after the last input data',
			},
			{
				displayName: 'Wait Unit',
				name: 'unit',
				type: 'options',
				options: [
					{
						name: 'Seconds',
						value: 'seconds',
					},
					{
						name: 'Minutes',
						value: 'minutes',
					},
					{
						name: 'Hours',
						value: 'hours',
					},
					{
						name: 'Days',
						value: 'days',
					},
				],
				default: 'seconds',
				description: 'The time unit of the Wait Amount value',
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add option',
				default: {},
				options: [
					{
						displayName: 'Avoid Key Collisions',
						description: 'Whether to prevent key collisions when used across multiple workflows',
						name: 'avoidCollisions',
						type: 'boolean',
						default: true,
					},
				],
			},
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const readyItems: INodeExecutionData[] = [];
		const discardedItems: INodeExecutionData[] = [];
		const credentials = await this.getCredentials<RedisCredential>('redis');
		const redisClient = setupRedisClient(credentials);

		let key = this.getNodeParameter('sessionkey', 0) as string;
		const content = this.getNodeParameter('content', 0);
		let waitAmount = this.getNodeParameter('amount', 0) as number;
		const unit = this.getNodeParameter('unit', 0);
		const { avoidCollisions } = this.getNodeParameter('options', 0) as {
			avoidCollisions?: boolean;
		};
		let currentTimer: NodeJS.Timeout | undefined;

		if (avoidCollisions) {
			// Add the workflow ID to the key to avoid collisions when the same key is used across different workflows
			const { id } = this.getWorkflow();
			key = id! + key;
		}

		if (unit === 'minutes') waitAmount *= 60;
		if (unit === 'hours') waitAmount *= 60 * 60;
		if (unit === 'days') waitAmount *= 60 * 60 * 24;
		waitAmount *= 1000;

		if (!content || (typeof content === 'string' && !content.trim())) {
			discardedItems.push({ json: {} });
			return [readyItems, discardedItems];
		}

		const getBufferState = async (): Promise<BufferState | null> => {
			try {
				const val = await redisClient.get(key);
				if (!val) return null;
				return JSON.parse(val) as BufferState;
			} catch {
				return null;
			}
		};

		this.onExecutionCancellation(async () => {
			if (currentTimer) {
				clearTimeout(currentTimer);
			}

			try {
				await redisClient.del(key);
				if (redisClient.isOpen) {
					await redisClient.quit();
				}
			} catch {
				// silent
			}
		});

		try {
			await redisClient.connect();

			const existsBuffer = await getBufferState();
			if (!existsBuffer) {
				// First message
				const bufferState: BufferState = {
					exp: Date.now() + waitAmount,
					data: [content],
				};

				await redisClient.set(key, JSON.stringify(bufferState));

				let resume = false;
				while (!resume) {
					const refreshBuffer = await getBufferState();
					if (!refreshBuffer) {
						throw new NodeOperationError(
							this.getNode(),
							`Error retrieving buffer state from Redis. Key: "${key}". Possible causes: nonexistent key, invalid JSON value, or connection error.`,
						);
					}

					// Recalculate remaining time based on the last expiration
					const timeRemaining = Math.max(0, refreshBuffer.exp - Date.now());
					resume = timeRemaining <= 0;

					if (resume) break;

					await new Promise((resolve) => {
						currentTimer = setTimeout(() => {
							currentTimer = undefined;
							resolve(true);
						}, timeRemaining);
					});
				}

				const finalBuffer = await getBufferState();
				if (finalBuffer && finalBuffer.data.length > 0) {
					readyItems.push({ json: { data: finalBuffer.data } });
				}

				// Delete the key so that the next execution starts a new batch
				await redisClient.del(key);
			} else {
				const { data } = existsBuffer;
				data.push(content);
				const bufferState = {
					exp: Date.now() + waitAmount,
					data,
				};

				await redisClient.set(key, JSON.stringify(bufferState));
				discardedItems.push({ json: {} });
			}
		} catch (error) {
			if (this.continueOnFail()) {
				readyItems.push({ json: { error: error.message } });
			} else {
				throw new NodeOperationError(this.getNode(), error);
			}
		} finally {
			if (redisClient.isOpen) {
				await redisClient.quit();
			}
		}

		return [readyItems, discardedItems];
	}
}
