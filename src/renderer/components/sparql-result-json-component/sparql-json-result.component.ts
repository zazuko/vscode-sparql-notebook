import { Component, ViewEncapsulation, computed, input, linkedSignal } from '@angular/core';
import { SparqlResultJson } from '../../model/sparql-result-json.model';
import { LiteralComponent } from '../literal-component/literal.component';
import { UriComponent } from '../uri-component/uri.component';
import { BNodeComponent } from '../bnode-component/bnode.component';
import { TripleComponent } from '../triple-component/triple.component';

const ROW_BATCH_SIZE = 100;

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
        @for (result of displayedBindings(); track $index) {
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
    @if (remainingRows() > 0) {
      <div style="display: flex; align-items: center; gap: 10px; margin-top: 8px; font-size: 0.9em;">
        <span style="opacity: 0.8;">
          Showing {{ displayedBindings().length }} of {{ totalRows() }} rows.
        </span>
        <button
          type="button"
          (click)="showMore()"
          style="background: var(--vscode-button-background, #0e639c); color: var(--vscode-button-foreground, #ffffff); border: none; border-radius: 2px; padding: 4px 10px; cursor: pointer; font-size: 1em;"
        >
          Show {{ nextBatchSize() }} more
        </button>
      </div>
    }
  `,
})
export class SparqlJsonResultComponent {
  readonly sparqlResult = input.required<SparqlResultJson>();
  readonly displayLimit = linkedSignal(() => {
    this.sparqlResult();
    return ROW_BATCH_SIZE;
  });

  readonly totalRows = computed(() => this.sparqlResult().results?.bindings?.length ?? 0);
  readonly displayedBindings = computed(() => (this.sparqlResult().results?.bindings ?? []).slice(0, this.displayLimit()));
  readonly remainingRows = computed(() => Math.max(0, this.totalRows() - this.displayedBindings().length));
  readonly nextBatchSize = computed(() => Math.min(ROW_BATCH_SIZE, this.remainingRows()));

  showMore(): void {
    this.displayLimit.update((limit) => limit + ROW_BATCH_SIZE);
  }
}
