import {
  CfProperties,
  Request,
  ExecutionContext,
  KVNamespace,
  D1Database,
} from '@cloudflare/workers-types';

declare module 'h3' {
  interface H3EventContext {
    cf: CfProperties;
    // Optional: present only with the Cloudflare preset (see server/plugins/cloudflare-context.ts)
    cloudflare?: {
      request: Request;
      env: {
        flipthecoin_emails_list: KVNamespace;
        DB: D1Database;
      };
      context: ExecutionContext;
    };
  }
}
