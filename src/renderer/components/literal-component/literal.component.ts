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
    if (!t || (t.type !== 'literal' && t.type !== 'typed-literal') || typeof t.value !== 'string') {
      return null;
    }
    const datatype = typeof t.datatype === 'string' && t.datatype
      ? t.datatype.replace('http://www.w3.org/2001/XMLSchema#', 'xsd:')
      : '';
    const languageTag = typeof t['xml:lang'] === 'string' ? t['xml:lang'] : '';
    return {
      datatype,
      value: t.value,
      languageTag,
    };
  });
}
