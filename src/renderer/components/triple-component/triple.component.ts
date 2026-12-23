import { Component, ViewEncapsulation, computed, forwardRef, input } from '@angular/core';
import { Term } from '../../model/sparql-result-json.model';
import { MAX_TRIPLE_NESTING_DEPTH, extractTripleTerms } from '../../renderer-utils';
import { UriComponent } from '../uri-component/uri.component';
import { LiteralComponent } from '../literal-component/literal.component';
import { BNodeComponent } from '../bnode-component/bnode.component';

@Component({
  selector: 'app-triple-component',
  standalone: true,
  encapsulation: ViewEncapsulation.None,
  imports: [UriComponent, LiteralComponent, BNodeComponent, forwardRef(() => TripleComponent)],
  template: `
    <div class="triple-component" style="display: flex; flex-direction: row;">
      @if (extracted().truncated) {
        <span class="triple-truncated" title="Maximum RDF-star triple nesting depth reached">&lt;&lt; … &gt;&gt;</span>
      } @else {
        @for (t of extracted().terms; track $index) {
          @if (t.type === 'uri') {
            <app-uri-component [term]="t" />
          } @else if (t.type === 'literal' || t.type === 'typed-literal') {
            <app-literal-component [term]="t" />
          } @else if (t.type === 'triple') {
            <app-triple-component [term]="t" [depth]="depth() + 1" />
          } @else if (t.type === 'bnode') {
            <app-bnode-component [term]="t" />
          }
        }
      }
    </div>
  `,
})
export class TripleComponent {
  readonly term = input.required<Term>();
  readonly depth = input<number>(0);

  readonly extracted = computed(() =>
    extractTripleTerms(this.term(), this.depth(), MAX_TRIPLE_NESTING_DEPTH)
  );
}
