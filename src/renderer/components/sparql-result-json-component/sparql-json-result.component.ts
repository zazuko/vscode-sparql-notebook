import { Component, ViewEncapsulation, input } from '@angular/core';
import { SparqlResultJson } from '../../model/sparql-result-json.model';
import { LiteralComponent } from '../literal-component/literal.component';
import { UriComponent } from '../uri-component/uri.component';
import { BNodeComponent } from '../bnode-component/bnode.component';
import { TripleComponent } from '../triple-component/triple.component';

@Component({
  selector: 'app-sparql-json-result',
  standalone: true,
  encapsulation: ViewEncapsulation.None,
  imports: [LiteralComponent, UriComponent, BNodeComponent, TripleComponent],
  template: `
    <table class="sparql-notebook">
      <thead>
        <tr class="sparql-notebook">
          @for (heading of sparqlResult().head.vars; track $index) {
            <th class="sparql-notebook">{{ heading }}</th>
          }
        </tr>
      </thead>
      <tbody>
        @for (result of sparqlResult().results?.bindings ?? []; track $index) {
          <tr class="sparql-notebook">
            @for (heading of sparqlResult().head.vars; track $index) {
              <td class="sparql-notebook">
                @if (result[heading] === undefined) {
                  <div></div>
                } @else if (result[heading].type === 'literal' || result[heading].type === 'typed-literal') {
                  <app-literal-component [term]="result[heading]" />
                } @else if (result[heading].type === 'uri') {
                  <app-uri-component [term]="result[heading]" />
                } @else if (result[heading].type === 'bnode') {
                  <app-bnode-component [term]="result[heading]" />
                } @else if (result[heading].type === 'triple') {
                  <app-triple-component [term]="result[heading]" />
                }
              </td>
            }
          </tr>
        }
      </tbody>
    </table>
  `,
})
export class SparqlJsonResultComponent {
  readonly sparqlResult = input.required<SparqlResultJson>();
}
