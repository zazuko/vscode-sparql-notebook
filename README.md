# VSCode SPARQL Notebook


⚠️ Note: Serialization has changed. The new format is more git friendly. Once a `.sparqlbook` file is saved in the new TOML format, older versions of the extension (`<= 1.0.15`) will not be able to open it. When saving a legacy `.sparqlbook` file in the new format for the first time, a one-time `<filename>.bak` backup is created automatically.

This extension provides a _SPARQL Notebook_ mode for [Visual Studio Code](https://code.visualstudio.com). This is a powerful way to document SPARQL queries and make them execute as notebook code cells.

Use a SPARQL notebook to:

- Provide hands-on SPARQL training
- Document data available via SPARQL
- Validate data via SPARQL
- Validate RDF data using SHACL shapes
- Run queries against a SPARQL endpoint
- Run queries against a local RDF file
- Execute SPARQL/SHACL code blocks directly from markdown files

This notebook can render SPARQL SELECT results and RDF graphs via SPARQL CONSTRUCT queries. It also supports SHACL validation against remote endpoints.

![sparql-notebook](https://user-images.githubusercontent.com/8033981/157274845-e722bace-16aa-4055-8a07-0b8fc5a8b112.gif)

The extension automatically installs the [Stardog RDF Grammars](https://marketplace.visualstudio.com/items?itemName=stardog-union.stardog-rdf-grammars) and [SPARQL Language Server](https://marketplace.visualstudio.com/items?itemName=stardog-union.vscode-langserver-sparql) extensions for SPARQL syntax highlighting and auto-completion.

This extension is still pretty raw but it works for us [tm]. Bug reports & contributions are very welcome!

## Get the Extension
- [VSCode Marketplace](https://marketplace.visualstudio.com/items?itemName=Zazuko.sparql-notebook)
- [Open VSX Registry](https://open-vsx.org/extension/zazuko/sparql-notebook)

## Use cases
SPARQL Notebook is very flexible and can be used for many different purposes. Check out the [use cases](./doc/01_use_cases.md) for more examples how to use it.


## Features

- Open any `.sparqlbook` file as a Notebook.
- Execute query blocks in the Notebook UI and view output.
- Configure endpoint connections in the SPARQL Notebook side panel.
- Export a `.sparqlbook` file to Markdown.
- Attach `.sparql` or `.rq` files to cells.
- Attach `.shacl` or `.ttl` files for SHACL validation cells.
- Use a local RDF file as a data source.
- Validate RDF data using SHACL shapes against remote endpoints (e.g., Apache Jena Fuseki).
- **Markdown Integration**: Open any `.md` file as a SPARQL Markdown Notebook to execute SPARQL and SHACL code blocks with inline results.

## Installation

You can install it directly from the Visual Studio Code Extension tab. It is available on the [Marketplace](https://marketplace.visualstudio.com/items?itemName=Zazuko.sparql-notebook)

## Usage

Open any `.sparqlbook` file with the `Open With` menu option. Then, select the `SPARQL Notebook` format. Connect to a SPARQL Endpoint and execute query blocks and view output interactively.

## Endpoints

Endpoints are the destinations for sending SPARQL queries, and there are two types:

### Remote Servers (HTTP / HTTPS)
You can connect to a remote server by clicking the `+` button in the `SPARQL Connections` panel. Fill in the server URL and optional credentials. If you omit credentials, the extension will attempt a connection without them. This connection is used throughout the entire notebook, except when a cell defines its own endpoint.

### Local Endpoints
Configure a local endpoint by right-clicking on a TTL, NT, or RDF file and selecting `SPARQL Notebook: Use File as Store`. This creates a new local endpoint populated with the chosen file's content. The entire notebook uses this endpoint, except when a cell specifies its own.

![local-file-store](https://github.com/zazuko/vscode-sparql-notebook/assets/8033981/c02dc4bd-1cd1-4c01-8032-cc2d74fceb5c)

### Cell-Specific Endpoints
You can assign an endpoint to a specific cell by adding a comment with the endpoint URL or file path in a code cell:

```sparql
# [endpoint=https://lindas.admin.ch/query]
```

or 
```sparql
# [endpoint=./relative/path/file.ttl]
```

```sparql
# [endpoint=/absolute/path/file.ttl]
```
Working with relative paths makes the notebook portable.

For file based endpoints you can have multiple files in the endpoint definitions in many ways:

Absolute or relative paths pattern are supported but i suggest to use relative paths for portability.
```sparql
# [endpoint=./rdf/{a,b}.ttl]
```
or 
```sparql
# [endpoint=./rdf/*.ttl]
```
or 
```sparql
# [endpoint=./rdf/a.ttl]
# [endpoint=./rdf/b.ttl]
```

Note: You cannot mix HTTP endpoints and file endpoints in the same cell.

### Cell Status Bar
The cell status bar displays information about the endpoint in use and its source.

## Code Cell (SPARQL Cell)
A code cell contains a SPARQL query, which can be a SELECT, ASK, CONSTRUCT, or DESCRIBE query. Execute a code cell by clicking the Run Cell button in the cell toolbar or pressing Ctrl+Enter (or Option+Enter on Mac).

### Query from a file
You can attach a query file to a cell. The query file will load and execute when you run the cell. Supported file extensions include `.sparql` and `.rq`. Saving the notebook also saves the query file.

![ext-query](https://github.com/zazuko/vscode-sparql-notebook/assets/8033981/68da289e-1d1f-4b6d-9986-bcfc455aa15a)

### Cell Status Bar
The cell status bar indicates whether the cell uses a query file.

## Markdown Integration

You can execute SPARQL and SHACL code blocks directly from any markdown file. This is useful for creating executable documentation, tutorials, or README files with runnable examples.

### How to Use

1. Right-click on any `.md` or `.markdown` file
2. Select **"Open With..."**
3. Choose **"SPARQL Markdown Notebook"**

The file opens as a notebook where:
- Regular markdown text becomes markdown cells
- Code blocks marked with ` ```sparql ` become executable SPARQL cells
- Code blocks marked with ` ```shacl ` become executable SHACL cells
- Other code blocks (JavaScript, Python, etc.) remain as markdown

### Example

Create a markdown file with SPARQL code blocks:

````markdown
# My Query Documentation

This query fetches data:

```sparql
# [endpoint=https://dbpedia.org/sparql]
SELECT ?city WHERE { ?city a dbo:City } LIMIT 10
```
````

When opened as a SPARQL Markdown Notebook, click the play button to execute the query and see results inline.

### Configuration

The markdown integration is enabled by default. Disable it in settings:

```json
{
  "sparqlbook.markdownIntegration.enabled": false
}
```

## FAQ

### Show SELECT Results as a Table

Technically that means set the default renderer for MIME-Type `application/sparql-results+json`.

1. in the output cell, choose `application/sparql-results+json`
2. Open the Command Palette (Ctrl+Shift+P or Cmd+Shift+P on Mac),
3. Search for "mime" and click: "Notebook: Save Mimetype Display Order"
4. You will be prompted to choose either to ...
   - enable that default setting globally (choose "User Settings")
   - or locally for that specific workspace (choose "Workspace Settings")

![save_mimetype_order](https://user-images.githubusercontent.com/8033981/172578922-73a4a3f5-3a55-4fc1-b961-bb4ce4df945c.gif)

### Export as Markdown

Right click a `.sparqlbook`file and select `Export to Markdown`.



## Contribute

This extension uses the [
Notebook API ](https://code.visualstudio.com/api/extension-guides/notebook). Contributions & bug fixes are always welcome!
h


> And if you are a company and you are using this tool in production, please consider sponsoring the project. This will help us to continue developing and maintaining this tool.

## Credits

- Stardog VSCode Extensions, https://github.com/stardog-union/stardog-vsc
- Oxigraph, https://github.com/oxigraph
- Random Fractals Inc., https://marketplace.visualstudio.com/items?itemName=RandomFractalsInc.vscode-data-table
- RDF Sketch, https://github.com/zazuko/rdf-sketch
- @arne-bdt for SHACL support and Markdown integration

And all contributors ❤️
