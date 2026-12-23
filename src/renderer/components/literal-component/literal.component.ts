import { Component, ViewEncapsulation, computed, input } from '@angular/core';
import { Term } from '../../model/sparql-result-json.model';

@Component({
  selector: 'app-literal-component',
  standalone: true,
  encapsulation: ViewEncapsulation.None,
  template: `
    <div class="row">
      <span title="Literal" class="value">{{ literal()?.value }}</span>
      <span class="meta">
        {{ literal()?.languageTag ? '@' + literal()?.languageTag : '' }}
      </span>
      @if (literal()?.datatype) {
        <span class="meta">
          {{ '^^' + literal()?.datatype }}
        </span>
      }
    </div>
  `,
})
export class LiteralComponent {
  readonly term = input.required<Term>();

  readonly literal = computed(() => {
    const t = this.term();
    if (!t || !t.value) {
      return null;
    }
    if (t.type !== 'literal' && t.type !== 'typed-literal') {
      throw new Error('Term is not a literal');
    }
    const datatype = t.datatype
      ? t.datatype.replace('http://www.w3.org/2001/XMLSchema#', 'xsd:')
      : '';
    return {
      datatype,
      value: t.value,
      languageTag: t['xml:lang'] ?? '',
    };
  });
}
