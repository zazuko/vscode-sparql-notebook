import { ExtensionContext, Uri } from 'vscode';
import { EndpointConfigurationV1 } from "../model/endpoint-configuration-v1";
import { HttpEndpoint } from "./http-endpoint/http-endpoint";
import { FileEndpoint } from "./file-endpoint/file-endpoint";
import { Endpoint } from "./endpoint";
import { extensionId } from '../extension';

export function isFileEndpointUrl(url: string | undefined): boolean {
    if (!url) {
        return false;
    }
    try {
        return new URL(url).protocol === 'file:';
    } catch {
        return false;
    }
}

class EndpointFactory {
    async createReadOnlyEndpoint(configuration: EndpointConfigurationV1, context: ExtensionContext): Promise<Endpoint | null> {
        if (!configuration.endpointURL) {
            return null;
        }
        if (isFileEndpointUrl(configuration.endpointURL)) {
            const fileEndpoint = new FileEndpoint();
            const loaded = await fileEndpoint.addFile(Uri.parse(configuration.endpointURL));
            return loaded ? fileEndpoint : null;
        }
        // get the password from the secret store
        const passwordFromStore = configuration.passwordKey ? await context.secrets.get(configuration.passwordKey) : undefined;
        const password = passwordFromStore ?? '';
        if (configuration.isQLever) {
            return new HttpEndpoint(configuration.endpointURL, configuration.user ?? '', password, true);
        }

        return new HttpEndpoint(configuration.endpointURL, configuration.user ?? '', password);
    }

    async createUpdateEndpoint(configuration: EndpointConfigurationV1, context: ExtensionContext): Promise<HttpEndpoint | null> {
        if (isFileEndpointUrl(configuration.endpointURL) || !configuration.updateEndpointURL) {
            return null;
        }
        if (configuration.isQLever) {
            // get the password from the secret store
            const passwordKey = `${extensionId}.${configuration.id}.qleverUpdateToken`
            const qleverAccessTokenFromStore = await context.secrets.get(passwordKey);
            const accessToken = qleverAccessTokenFromStore ?? '';
            return new HttpEndpoint(configuration.updateEndpointURL, configuration.user ?? '', accessToken, true);
        }
        // get the update password from the secret store, falling back to the read password if not set
        const updatePasswordKey = configuration.updatePasswordKey ?? `${extensionId}.${configuration.id}.updatePassword`;
        const updatePasswordFromStore = await context.secrets.get(updatePasswordKey);
        const readPasswordFromStore = configuration.passwordKey ? await context.secrets.get(configuration.passwordKey) : undefined;
        const password = updatePasswordFromStore || readPasswordFromStore || '';
        const user = configuration.updateUser || configuration.user || '';
        return new HttpEndpoint(configuration.updateEndpointURL, user, password);
    }

}

export const endpointFactory = new EndpointFactory();

