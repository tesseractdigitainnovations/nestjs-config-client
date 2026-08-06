import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import * as fs from 'fs';
import * as os from 'os';
import { remoteConfigSchema, localConfigSchema } from './config.validation';

@Injectable()
export class ConfigClientService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ConfigClientService.name);
  private config: any = {};
  private intervalId: NodeJS.Timeout | null = null;

  private readonly serverUrl = process.env.CONFIG_SERVER_URL;
  private readonly appName = process.env.CONFIG_APP_NAME;
  private readonly profile = process.env.CONFIG_PROFILE;
  private readonly refreshInterval = parseInt(process.env.CONFIG_REFRESH_INTERVAL || '0', 10); // in ms, 0 means no refresh

  // Authentication properties
  private readonly authMode = (process.env.CONFIG_AUTH_MODE || 'anonymous').toLowerCase();
  private readonly username = process.env.CONFIG_SERVER_USERNAME || process.env.CONFIG_SERVER_USER;
  private readonly password = process.env.CONFIG_SERVER_PASSWORD || process.env.CONFIG_SERVER_PASS;
  private readonly tokenPath = process.env.CONFIG_AUTH_TOKEN_PATH || '/var/run/secrets/kubernetes.io/serviceaccount/token';

  constructor(private readonly http: HttpService) {}

  async onModuleInit() {
    this.validateLocalConfig();
    await this.fetchConfig();
    this.startPeriodicRefresh();
  }

  onModuleDestroy() {
    if (this.intervalId) clearInterval(this.intervalId);
  }

  private startPeriodicRefresh() {
    if (this.refreshInterval > 0) {
      this.logger.log(`Starting periodic config refresh every ${this.refreshInterval} ms`);
      this.intervalId = setInterval(async () => {
        await this.fetchConfig();
        this.logger.debug(`Current config: ${JSON.stringify(this.config)}`);
      }, this.refreshInterval);
    }
  }

  private validateLocalConfig() {
    const localConfig = {
      CONFIG_SERVER_URL: this.serverUrl,
      CONFIG_APP_NAME: this.appName,
      CONFIG_PROFILE: this.profile,
      CONFIG_REFRESH_INTERVAL: this.refreshInterval,
      CONFIG_AUTH_MODE: this.authMode,
    };
    const { error } = localConfigSchema.validate(localConfig);
    if (error) {
      throw new Error(`Local config validation error: ${error.message}`);
    }
    this.logger.log('Local configuration validated successfully');
  }

  private validateRemoteConfig(config: any) {
    const { error, value } = remoteConfigSchema.validate(config, { allowUnknown: true });
    if (error) {
      throw new Error(`Remote config validation error: ${error.message}`);
    }
    return value;
  }

  async fetchConfig() {
    const url = `${this.serverUrl}/${this.appName}/${this.profile}`;
    try {
      this.logger.log(`Fetching config from ${url} (Mode: ${this.authMode})...`);

      const headers: Record<string, string> = {
        'x-svc-name': this.appName || 'unknown',
        'x-host-name': os.hostname(),
      };

      const requestOptions: any = {
        headers,
      };

      if (this.authMode === 'basic') {
        if (!this.username || !this.password) {
          throw new Error('CONFIG_SERVER_USERNAME and CONFIG_SERVER_PASSWORD are required when CONFIG_AUTH_MODE=basic');
        }
        requestOptions.auth = {
          username: this.username,
          password: this.password,
        };
      } else if (this.authMode === 'service-account') {
        if (!fs.existsSync(this.tokenPath)) {
          throw new Error(`Kubernetes ServiceAccount token file not found at path: ${this.tokenPath}`);
        }
        const token = fs.readFileSync(this.tokenPath, 'utf8').trim();
        headers.Authorization = `Bearer ${token}`;
      }

      const response = await firstValueFrom(this.http.get(url, requestOptions));

      // ensure response server is up and response format is correct
      if (response.status !== 200) {
        throw new Error(`Failed to fetch configs: ${response.statusText}`);
      }

      // if response is wrapped in { statusCode, timeStamp, success, requestId, data }, extract data
      const configData = response.data?.data || response.data;
      this.config = this.validateRemoteConfig(configData);
      this.logger.log(`Config updated and validated successfully`);
    } catch (err: any) {
      console.error('Error fetching config:', err.message, `URL: ${url}`, "<-- possibly config server is down or unreachable");
      this.logger.error(`Failed to fetch/validate config: ${err.message}`);
    }
  }

  get(key: string, defaultValue: any = null): any {
    return this.config[key] ?? defaultValue;
  }
}
