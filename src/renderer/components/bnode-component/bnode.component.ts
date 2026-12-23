import { Component, ViewEncapsulation, computed, input } from '@angular/core';
import { Term } from '../../model/sparql-result-json.model';
import { shrinkBnode } from './shrink-bnode';

@Component({
  selector: 'app-bnode-component',
  standalone: true,
  encapsulation: ViewEncapsulation.None,
  template: `
    <div style="display: flex; flex-direction: row;">
      <span title="Blank Node">{{ blankNode()?.value }}</span>
    </div>
  `,
})
export class BNodeComponent {
  readonly term = input.required<Term>();

  readonly blankNode = computed(() => {
    const t = this.term();
    if (!t || !t.value) {
      return null;
    }
    if (t.type !== 'bnode') {
      throw new Error('Term is not a blank node');
    }
    return {
      value: shrinkBnode(t.value),
    };
  });
}
