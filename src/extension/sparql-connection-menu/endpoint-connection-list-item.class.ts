import * as vscode from "vscode";
import * as path from "path";
import { EndpointConfigurationV1 } from "../model/endpoint-configuration-v1";


export class EndpointConnectionListItem extends vscode.TreeItem {
    constructor(
        public readonly config: EndpointConfigurationV1,
        public readonly isActive: boolean,
        public override readonly collapsibleState: vscode.TreeItemCollapsibleState,
        public override readonly command?: vscode.Command
    ) {
        super(config.name, collapsibleState);

        if (isActive) {
            this.iconPath = {
                dark: vscode.Uri.file(path.join(assetsPath, "dark", "endpoint-connected.svg")),
                light: vscode.Uri.file(path.join(assetsPath, "light", "endpoint-connected.svg")),
            };
            this.description = "Connected";
        } else {
            this.iconPath = {
                dark: vscode.Uri.file(path.join(assetsPath, "dark", "endpoint.svg")),
                light: vscode.Uri.file(path.join(assetsPath, "light", "endpoint.svg")),
            };
            this.description = "Inactive";
        }
        this.contextValue = "database";
    }
}

export const assetsPath = path.join(__filename, "..", "..", "assets");
