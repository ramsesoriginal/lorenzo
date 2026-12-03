import { createTenantReads } from '@lorenzo/api-client';
import { client } from './api';

export const { listTenants, getTenant } = createTenantReads(client);
