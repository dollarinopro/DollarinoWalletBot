export interface Env {
  DB?: D1Database;
  COPY_BOT_DO?: DurableObjectNamespace;
  ASSETS?: Fetcher;
  APP_NAME?: string;
  PUBLIC_WEB_URL?: string;
  DEFAULT_CHAIN?: string;
  EXECUTION_TICK_SECONDS?: string;
  HELIUS_API_KEY?: string;
  ALCHEMY_API_KEY?: string;
  GOPLUS_APP_KEY?: string;
  VAULT_ENCRYPTION_SECRET?: string;
  OWNER_TELEGRAM_ID?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_BOT_USERNAME?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
}
