import { Component, ViewEncapsulation, input } from '@angular/core';
import { SparqlResultJson } from '../../model/sparql-result-json.model';

@Component({
  selector: 'app-sparql-ask-result',
  standalone: true,
  encapsulation: ViewEncapsulation.None,
  template: `
    <table>
      <tr>
        <td>{{ sparqlAskResult().boolean ? '✅ yes' : '❌ no' }}</td>
      </tr>
    </table>
  `,
})
export class SparqlAskResultComponent {
  readonly sparqlAskResult = input.required<SparqlResultJson>();
}
