import { Component, ViewEncapsulation, computed, input, linkedSignal } from '@angular/core';
import { SparqlResultJson, Term } from '../../model/sparql-result-json.model';
import { getBindingTerm, getSafeResultBindings, getSafeResultVars } from '../../renderer-utils';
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
          @for (heading of vars(); track $index) {
            <th class="sparql-notebook">{{ heading }}</th>
          }
        </tr>
      </thead>
      <tbody>
        @for (result of displayedBindings(); track $index) {
          <tr class="sparql-notebook">
            @for (heading of vars(); track $index) {
              <td class="sparql-notebook">
                @if (getTerm(result, heading); as term) {
                  @if (term.type === 'literal' || term.type === 'typed-literal') {
                    <app-literal-component [term]="term" />
                  } @else if (term.type === 'uri') {
                    <app-uri-component [term]="term" />
                  } @else if (term.type === 'bnode') {
                    <app-bnode-component [term]="term" />
                  } @else if (term.type === 'triple') {
                    <app-triple-component [term]="term" />
                  }
                } @else {
                  <div></div>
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

  readonly vars = computed(() => getSafeResultVars(this.sparqlResult()));
  readonly allBindings = computed(() => getSafeResultBindings(this.sparqlResult()));
  readonly totalRows = computed(() => this.allBindings().length);
  readonly displayedBindings = computed(() => this.allBindings().slice(0, this.displayLimit()));
  readonly remainingRows = computed(() => Math.max(0, this.totalRows() - this.displayedBindings().length));
  readonly nextBatchSize = computed(() => Math.min(ROW_BATCH_SIZE, this.remainingRows()));

  getTerm(row: Record<string, Term>, heading: string): Term | undefined {
    return getBindingTerm(row, heading);
  }

  showMore(): void {
    this.displayLimit.update((limit) => limit + ROW_BATCH_SIZE);
  }
}
