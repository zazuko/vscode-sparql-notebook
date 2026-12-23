import { ApplicationRef, ComponentRef, Injector, createComponent, provideZonelessChangeDetection } from '@angular/core';
import { createApplication } from '@angular/platform-browser';
import { ActivationFunction, OutputItem } from 'vscode-notebook-renderer';
import { SparqlJsonResultComponent } from './components/sparql-result-json-component/sparql-json-result.component';
import { SparqlAskResultComponent } from './components/sparql-result-ask-component/sparql-ask-result.component';
import { BNodeShrinker } from './components/bnode-component/shrink-bnode';
import { Prefixes } from './prefix.class';
import { BNODE_SHRINKER_TOKEN, PREFIXES_TOKEN } from './renderer-tokens';
import { isAskResult } from './renderer-utils';

import './components/sparql-result-json-component/sparql-json-result-component.css';
import './components/uri-component/uri-component.css';
import './components/literal-component/literal-component.css';
import './components/triple-component/triple-component.css';

let appRefPromise: Promise<ApplicationRef> | undefined;

function getApplicationRef(): Promise<ApplicationRef> {
  if (!appRefPromise) {
    appRefPromise = createApplication({
      providers: [provideZonelessChangeDetection()],
    });
  }
  return appRefPromise;
}

function injectRendererCss(): void {
  const id = 'sparql-notebook-renderer-css';
  if (!document.getElementById(id)) {
    const link = document.createElement('link');
    link.id = id;
    link.rel = 'stylesheet';
    link.type = 'text/css';
    // Path is relative to the renderer JS file
    link.href = new URL('./sparql-result-json.css', import.meta.url).toString();
    document.head.appendChild(link);
  }
}

export const activate: ActivationFunction = () => {
  injectRendererCss();

  const activeComponents = new Map<string, { ref: ComponentRef<unknown>; appRef: ApplicationRef }>();

  const destroyOutput = (id: string): void => {
    const entry = activeComponents.get(id);
    if (entry) {
      entry.appRef.detachView(entry.ref.hostView);
      entry.ref.destroy();
      activeComponents.delete(id);
    }
  };

  return {
    async renderOutputItem(outputItem: OutputItem, element: HTMLElement, signal: AbortSignal) {
      destroyOutput(outputItem.id);

      const appRef = await getApplicationRef();
      if (signal?.aborted) {
        return;
      }

      // Guard against concurrent re-renders while awaiting getApplicationRef()
      destroyOutput(outputItem.id);

      let data: unknown;
      try {
        data = outputItem.json();
      } catch {
        element.textContent = 'Invalid SPARQL JSON result';
        return;
      }

      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        element.textContent = 'Invalid SPARQL JSON result';
        return;
      }

      element.textContent = '';

      if (isAskResult(data)) {
        const componentRef = createComponent(SparqlAskResultComponent, {
          environmentInjector: appRef.injector,
          hostElement: element,
        });
        componentRef.setInput('sparqlAskResult', data);
        appRef.attachView(componentRef.hostView);
        componentRef.changeDetectorRef.detectChanges();
        activeComponents.set(outputItem.id, { ref: componentRef, appRef });
      } else {
        const prefixMap = (outputItem.metadata as { prefixMap?: Record<string, string> } | undefined)?.prefixMap ?? {};
        const outputPrefixes = new Prefixes();
        outputPrefixes.loadMap(prefixMap);
        const outputBNodeShrinker = new BNodeShrinker();

        const elementInjector = Injector.create({
          providers: [
            { provide: PREFIXES_TOKEN, useValue: outputPrefixes },
            { provide: BNODE_SHRINKER_TOKEN, useValue: outputBNodeShrinker },
          ],
          parent: appRef.injector,
        });

        const componentRef = createComponent(SparqlJsonResultComponent, {
          environmentInjector: appRef.injector,
          elementInjector,
          hostElement: element,
        });
        componentRef.setInput('sparqlResult', data);
        appRef.attachView(componentRef.hostView);
        componentRef.changeDetectorRef.detectChanges();
        activeComponents.set(outputItem.id, { ref: componentRef, appRef });
      }
    },

    disposeOutputItem(id?: string) {
      if (id === undefined) {
        for (const existingId of Array.from(activeComponents.keys())) {
          destroyOutput(existingId);
        }
      } else {
        destroyOutput(id);
      }
    },
  };
};
