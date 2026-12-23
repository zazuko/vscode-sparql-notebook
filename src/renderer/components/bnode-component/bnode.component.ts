import { Component, ViewEncapsulation, computed, inject, input } from '@angular/core';
import { Term } from '../../model/sparql-result-json.model';
import { BNodeShrinker } from './shrink-bnode';
import { BNODE_SHRINKER_TOKEN } from '../../renderer-tokens';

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
  readonly #shrinker = inject(BNODE_SHRINKER_TOKEN, { optional: true }) ?? new BNodeShrinker();
  readonly term = input.required<Term>();

  readonly blankNode = computed(() => {
    const t = this.term();
    if (!t || t.type !== 'bnode' || typeof t.value !== 'string' || !t.value) {
      return null;
    }
    return {
      value: this.#shrinker.shrink(t.value),
    };
  });
}
