import { ExtensionContext, window } from "vscode";
import { extensionId, storageKey } from "../extension";
import { EndpointConfigurationV1, EndpointConfigurationV1WithPassword, migrateEndpointConfigurationsToV1 } from "../model/endpoint-configuration-v1";
import { EndpointConfiguration } from "../model/endpoint-configuration";
import {
    hasEndpointOriginChanged,
    isFileEndpointUrlString,
    isValidConnectionId,
} from "./connection-security";


class ConnectionConfigurationManager {
    #extensionContext: ExtensionContext | undefined = undefined;


    async initialize(context: ExtensionContext): Promise<void> {
        if (this.#extensionContext) {
            throw new Error("Extension context has already been set.");
        }
        this.#extensionContext = context;
        await this.#migrateOldConfigurations(context);
    }

    async #migrateOldConfigurations(context: ExtensionContext): Promise<void> {
        const configs = context.globalState.get<(EndpointConfiguration | EndpointConfigurationV1)[]>(storageKey, []);
        const oldConfigs = configs.filter(cfg => (cfg as EndpointConfigurationV1).configVersion === undefined);
        const newConfigs = configs.filter(cfg => (cfg as EndpointConfigurationV1).configVersion === 1);

        if (oldConfigs.length) {
            const migratedConfigs = await migrateEndpointConfigurationsToV1(oldConfigs, context);
            await context.globalState.update(storageKey, [...migratedConfigs, ...newConfigs]);
        }
    }

    getConnections(): EndpointConfigurationV1[] {
        if (!this.#extensionContext) {
            throw new Error("ConnectionConfigurationManager is not initialized.");
        }
        return this.#extensionContext.globalState.get<EndpointConfigurationV1[]>(storageKey, []);
    }

    async update(updatedConfig: Partial<EndpointConfigurationV1WithPassword>): Promise<EndpointConfigurationV1> {
        if (!this.#extensionContext) {
            throw new Error("ConnectionConfigurationManager is not initialized.");
        }
        if (!isValidConnectionId(updatedConfig.id)) {
            throw new Error("Connection configuration must have a valid UUID id.");
        }

        const context = this.#extensionContext;
        const configs = [...this.getConnections()];
        const id = updatedConfig.id;

        // Find existing config by id
        let indexOfUpdatedConfig = configs.findIndex(cfg => cfg.id === id);
        const previousConfig: EndpointConfigurationV1 | undefined =
            indexOfUpdatedConfig !== -1 ? { ...configs[indexOfUpdatedConfig] } : undefined;

        if (indexOfUpdatedConfig === -1) {
            configs.push(updatedConfig as EndpointConfigurationV1);
            indexOfUpdatedConfig = configs.length - 1;
        }

        const didPasswordChange = 'password' in updatedConfig;
        const didUpdatePasswordChange = 'updatePassword' in updatedConfig;
        const didQleverUpdateTokenChange = 'qleverUpdateToken' in updatedConfig;

        const mergedConfig: EndpointConfigurationV1 & Partial<EndpointConfigurationV1WithPassword> = {
            ...configs[indexOfUpdatedConfig],
            ...updatedConfig,
            id,
        };

        const passwordKey = `${extensionId}.${id}`;
        const updatePasswordKey = `${extensionId}.${id}.updatePassword`;
        const qleverUpdateTokenKey = `${extensionId}.${id}.qleverUpdateToken`;

        const isNowFileEndpoint = isFileEndpointUrlString(mergedConfig.endpointURL);
        const readOriginChanged = hasEndpointOriginChanged(previousConfig?.endpointURL, mergedConfig.endpointURL);
        const updateOriginChanged = hasEndpointOriginChanged(previousConfig?.updateEndpointURL, mergedConfig.updateEndpointURL);
        const writeEndpointRemoved = Boolean(previousConfig?.updateEndpointURL) && !mergedConfig.updateEndpointURL;

        const clearedOrigins: string[] = [];

        // 1. Handle read password lifecycle
        if (isNowFileEndpoint) {
            await this.#deleteSecretKeys(context, [previousConfig?.passwordKey, passwordKey]);
            delete mergedConfig.passwordKey;
        } else if (didPasswordChange) {
            const password = updatedConfig.password;
            if (password) {
                await context.secrets.store(passwordKey, password);
                mergedConfig.passwordKey = passwordKey;
            } else {
                await this.#deleteSecretKeys(context, [previousConfig?.passwordKey, passwordKey]);
                delete mergedConfig.passwordKey;
            }
        } else if (readOriginChanged) {
            // Endpoint host/scheme/port changed without explicitly setting a new password:
            // clear previous server's credentials so they are never forwarded to the new origin.
            const hadReadSecret = Boolean(
                previousConfig?.passwordKey && await context.secrets.get(previousConfig.passwordKey)
            );
            await this.#deleteSecretKeys(context, [previousConfig?.passwordKey, passwordKey]);
            delete mergedConfig.passwordKey;
            if (hadReadSecret) {
                clearedOrigins.push('read');
            }
        }

        // 2. Handle write / update credentials lifecycle
        if (isNowFileEndpoint || writeEndpointRemoved) {
            await this.#deleteSecretKeys(context, [
                previousConfig?.updatePasswordKey,
                updatePasswordKey,
                qleverUpdateTokenKey,
            ]);
            delete mergedConfig.updatePasswordKey;
        } else {
            // If QLever mode toggled, remove the other mode's unused secret
            if (previousConfig?.isQLever && mergedConfig.isQLever === false) {
                await this.#deleteSecretKeys(context, [qleverUpdateTokenKey]);
            } else if (!previousConfig?.isQLever && mergedConfig.isQLever === true) {
                await this.#deleteSecretKeys(context, [previousConfig?.updatePasswordKey, updatePasswordKey]);
                delete mergedConfig.updatePasswordKey;
            }

            if (didUpdatePasswordChange) {
                const updatePassword = updatedConfig.updatePassword;
                if (updatePassword) {
                    await context.secrets.store(updatePasswordKey, updatePassword);
                    mergedConfig.updatePasswordKey = updatePasswordKey;
                } else {
                    await this.#deleteSecretKeys(context, [previousConfig?.updatePasswordKey, updatePasswordKey]);
                    delete mergedConfig.updatePasswordKey;
                }
            } else if (updateOriginChanged) {
                const hadUpdateSecret = Boolean(
                    await context.secrets.get(previousConfig?.updatePasswordKey ?? updatePasswordKey)
                );
                await this.#deleteSecretKeys(context, [previousConfig?.updatePasswordKey, updatePasswordKey]);
                delete mergedConfig.updatePasswordKey;
                if (hadUpdateSecret) {
                    clearedOrigins.push('update');
                }
            }

            if (didQleverUpdateTokenChange) {
                const qleverUpdateToken = updatedConfig.qleverUpdateToken;
                if (qleverUpdateToken) {
                    await context.secrets.store(qleverUpdateTokenKey, qleverUpdateToken);
                } else {
                    await this.#deleteSecretKeys(context, [qleverUpdateTokenKey]);
                }
            } else if (updateOriginChanged) {
                const hadQleverToken = Boolean(await context.secrets.get(qleverUpdateTokenKey));
                await this.#deleteSecretKeys(context, [qleverUpdateTokenKey]);
                if (hadQleverToken && !clearedOrigins.includes('update')) {
                    clearedOrigins.push('update');
                }
            }
        }

        // Never persist raw secret fields in globalState
        delete mergedConfig.password;
        delete mergedConfig.updatePassword;
        delete mergedConfig.qleverUpdateToken;

        configs[indexOfUpdatedConfig] = mergedConfig;
        await context.globalState.update(storageKey, configs);

        if (clearedOrigins.length > 0) {
            window.showInformationMessage(
                `Stored ${clearedOrigins.join(' and ')} credentials for "${mergedConfig.name}" were cleared because the endpoint URL origin changed. Re-enter credentials if required.`
            );
        }

        return mergedConfig;
    }

    async #deleteSecretKeys(context: ExtensionContext, keys: Array<string | undefined>): Promise<void> {
        const uniqueKeys = new Set<string>();
        for (const key of keys) {
            if (key) {
                uniqueKeys.add(key);
            }
        }
        for (const key of uniqueKeys) {
            await context.secrets.delete(key);
        }
    }
}


export const connectionConfigurationManager = new ConnectionConfigurationManager();
