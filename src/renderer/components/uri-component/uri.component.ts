import { Component, ViewEncapsulation, computed, input, signal } from '@angular/core';
import { Term } from '../../model/sparql-result-json.model';
import { prefix } from '../../prefix.class';
import { isSafeUri } from '../../uri-utils';

@Component({
  selector: 'app-uri-component',
  standalone: true,
  encapsulation: ViewEncapsulation.None,
  template: `
    <div class="uri-component" style="display: flex; flex-direction: row;">
      @if (uri(); as u) {
        @if (u.isSafe) {
          <a class="sparql-notebook" [href]="u.href">{{ (u.isPrefixed ? '' : '<') + u.value + (u.isPrefixed ? '' : '>') }}</a>
        } @else {
          <span class="sparql-notebook" [title]="'Blocked unsafe URI scheme: ' + u.href">{{ (u.isPrefixed ? '' : '<') + u.value + (u.isPrefixed ? '' : '>') }}</span>
        }
      }
      @if (isLinkClicked()) {
        <span title="copied" class="link-icon disappear">📋</span>
      } @else {
        <span title="click to copy iri" class="link-icon" (click)="handleLinkIconClick()">🔗</span>
      }
    </div>
  `,
})
export class UriComponent {
  readonly term = input.required<Term>();
  readonly isLinkClicked = signal(false);

  readonly uri = computed(() => {
    const t = this.term();
    if (!t || !t.value) {
      return null;
    }
    if (t.type !== 'uri') {
      throw new Error('Term is not an uri');
    }
    const href = t.value;
    const prefixedValue = prefix.shrink(t.value);
    const value = prefixedValue.length > 0 ? prefixedValue : t.value;
    return {
      value,
      href,
      isPrefixed: href !== value,
      isSafe: isSafeUri(href),
    };
  });

  handleLinkIconClick(): void {
    const u = this.uri();
    if (u) {
      navigator.clipboard.writeText(u.href);
      this.isLinkClicked.set(true);
      setTimeout(() => {
        this.isLinkClicked.set(false);
      }, 800);
    }
  }
}
