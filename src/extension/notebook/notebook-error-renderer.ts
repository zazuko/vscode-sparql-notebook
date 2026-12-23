
import { NotebookCellExecution, window, commands } from 'vscode';
import { SimpleHttpResponse, Endpoint } from '../endpoint/endpoint';
import { MimeType } from '../const/enum/mime-type';
import { QLeverError } from '../endpoint/model/qlever-error';
import { SparqlQuery } from '../endpoint/model/sparql-query';
import { notebookEndpoint } from '../endpoint/endpoint';
import { writeError } from '../sparql-query-handler/helper/write-error';

export class NotebookErrorRenderer {

    public showHttpErrorMessage(queryResult: SimpleHttpResponse, httpErrorStatusText: string, endpoint: Endpoint, execution: NotebookCellExecution) {
        let errorMessage = `\n`;

        if (endpoint.isQLeverEndpoint) {
            try {
                const errorObject = JSON.parse(queryResult.data) as Partial<QLeverError> | null;
                if (errorObject && errorObject.exception && errorObject.metadata) {
                    errorMessage += `${errorObject.exception} at line ${errorObject.metadata.line}, position ${errorObject.metadata.positionInLine}`;
                } else {
                    errorMessage += queryResult.data;
                }
            } catch {
                errorMessage += queryResult.data;
            }
        } else if (queryResult.headers['content-type'] === MimeType.json) {
            try {
                const errorObject = JSON.parse(queryResult.data) as { message?: string } | null;
                if (errorObject && typeof errorObject === 'object' && errorObject.message) {
                    errorMessage += errorObject.message;
                } else {
                    errorMessage += JSON.stringify(errorObject, null, 2);
                }
            } catch {
                errorMessage += queryResult.data;
            }
        } else {
            errorMessage += queryResult.data;
        }

        execution.replaceOutput([
            writeError(errorMessage)
        ]);
    }

    public showNetworkErrorMessage(error: unknown, execution: NotebookCellExecution) {
        const err = error as { message?: string; response?: { data?: { message?: string } | string; status?: number; statusText?: string } };
        let errorMessage = err?.message ?? "error";
        if (err && typeof err === "object" && "response" in err && err.response && "data" in err.response && err.response.data) {
            if (typeof err.response.data === "object" && "message" in err.response.data && err.response.data.message) {
                errorMessage += "\n" + err.response.data.message;
            } else {
                errorMessage += "\n" + err.response.data + "\nstatus: " + err.response.status + " " + err.response.statusText;
            }
        }
        execution.replaceOutput([
            writeError(errorMessage)
        ]);
    }

    public showConnectionErrorMessage(sparqlQuery: SparqlQuery, execution: NotebookCellExecution) {
        let errorMessage = "";

        if (sparqlQuery.isUpdateQuery && notebookEndpoint.endpoint) {
            errorMessage = "Not connected to a SPARQL Update Endpoint. Configure your endpoint settings.";
        } else {
            errorMessage = "Not connected to a SPARQL Endpoint";

            const actionButton = "Connect to SPARQL Endpoint";

            window.showErrorMessage(errorMessage, actionButton).then((action) => {
                if (action === actionButton) {
                    commands.executeCommand('sparql-notebook.connect');
                }
            });

        }

        execution.replaceOutput([
            writeError(errorMessage)
        ]);
    }
}
