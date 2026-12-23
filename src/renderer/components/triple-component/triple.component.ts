import { Component, ViewEncapsulation, computed, forwardRef, input } from '@angular/core';
import { Term } from '../../model/sparql-result-json.model';
import { UriComponent } from '../uri-component/uri.component';
import { LiteralComponent } from '../literal-component/literal.component';
import { BNodeComponent } from '../bnode-component/bnode.component';

interface TripleTermValue {
  subject: Term;
  predicate: Term;
  object: Term;
}

@Component({
  selector: 'app-triple-component',
  standalone: true,
  encapsulation: ViewEncapsulation.None,
  imports: [UriComponent, LiteralComponent, BNodeComponent, forwardRef(() => TripleComponent)],
  template: `
    <div class="triple-component" style="display: flex; flex-direction: row;">
      @for (t of tripleTerms(); track $index) {
        @if (t.type === 'uri') {
          <app-uri-component [term]="t" />
        } @else if (t.type === 'literal' || t.type === 'typed-literal') {
          <app-literal-component [term]="t" />
        } @else if (t.type === 'triple') {
          <app-triple-component [term]="t" />
        } @else if (t.type === 'bnode') {
          <app-bnode-component [term]="t" />
        }
      }
    </div>
  `,
})
export class TripleComponent {
  readonly term = input.required<Term>();

  readonly tripleTerms = computed<Term[]>(() => {
    const t = this.term();
    if (!t || !t.value) {
      return [];
    }
    if (t.type !== 'triple') {
      throw new Error('Term is not a triple');
    }
    const tripleTermValue = t.value as unknown as TripleTermValue;
    return [tripleTermValue.subject, tripleTermValue.predicate, tripleTermValue.object];
  });
}
