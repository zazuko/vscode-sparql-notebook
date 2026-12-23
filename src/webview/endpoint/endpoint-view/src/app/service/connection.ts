import { Injectable, signal } from '@angular/core';
declare function acquireVsCodeApi(): { postMessage: (msg: any) => void };

@Injectable({
  providedIn: 'root'
})
export class Connection {
  #vscode = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : null;

  #connection = signal<EndpointConfigurationV1 | null>(null);
  connection = this.#connection.asReadonly();

  #selectedFile = signal<{ url: string; seq: number } | null>(null);
  selectedFile = this.#selectedFile.asReadonly();
  #fileSelectSeq = 0;

  constructor() {
    window.addEventListener('message', (event) => {
      if (event.data?.type === 'active-connection') {
        this.#connection.set(event.data.data as EndpointConfigurationV1);
      } else if (event.data?.type === 'new-connection') {
        this.#connection.set(event.data.data as EndpointConfigurationV1);
      } else if (event.data?.type === 'file-selected' && typeof event.data.data === 'string') {
        this.#selectedFile.set({ url: event.data.data, seq: ++this.#fileSelectSeq });
      } else if (event.data?.type === 'connection-deleted' && event.data.data?.id) {
        if (this.#connection()?.id === event.data.data.id) {
          this.#connection.set(null);
        }
      }
    });
  }

  browseFile() {
    if (this.#vscode) {
      this.#vscode.postMessage({ type: 'browse-file' });
    } else {
      console.warn('VS Code API not available. Message not sent.');
    }
  }

  updateConnection(data: Partial<EndpointConfigurationV1WithPassword>) {
    // write this data back to vscode extension with an event
    if (this.#vscode) {
      this.#vscode.postMessage({ type: 'update-connection', data });
    } else {
      // fallback for non-webview environments (optional)
      console.warn('VS Code API not available. Message not sent.');
    }
  }

}

export interface EndpointConfigurationV1 {
  // Configuration schema version (required)
  configVersion: number;

  // Stable internal identifier (required)
  id: string;

  // Old fields for backward compatibility
  name: string;
  endpointURL: string;
  user?: string;
  passwordKey?: string;

  // New: optional update endpoint
  updateEndpointURL?: string;
  // New: optional authentication for update endpoint
  updateUser?: string;
  updatePasswordKey?: string;

  // QLever-specific: update token for QLever endpoints
  qleverUpdateToken?: string;
  isQLever?: boolean;
}


export interface EndpointConfigurationV1WithPassword extends EndpointConfigurationV1 {
  password: string;
  updatePassword?: string;
  qleverUpdateToken?: string;
}
