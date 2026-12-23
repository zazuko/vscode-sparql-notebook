import { ApplicationRef, createComponent, provideZonelessChangeDetection } from '@angular/core';
import { createApplication } from '@angular/platform-browser';
import { ActivationFunction, OutputItem } from 'vscode-notebook-renderer';
import { SparqlJsonResultComponent } from './components/sparql-result-json-component/sparql-json-result.component';
import { SparqlAskResultComponent } from './components/sparql-result-ask-component/sparql-ask-result.component';
import { prefix } from './prefix.class';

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
  return {
    async renderOutputItem(outputItem: OutputItem, element: HTMLElement) {
      const appRef = await getApplicationRef();
      const data = outputItem.json();
      element.innerHTML = '';

      if (Object.prototype.hasOwnProperty.call(data, 'boolean')) {
        const componentRef = createComponent(SparqlAskResultComponent, {
          environmentInjector: appRef.injector,
          hostElement: element,
        });
        componentRef.setInput('sparqlAskResult', data);
        appRef.attachView(componentRef.hostView);
        componentRef.changeDetectorRef.detectChanges();
      } else {
        const prefixMap = (outputItem.metadata as { prefixMap?: Record<string, string> } | undefined)?.prefixMap ?? {};
        prefix.loadMap(prefixMap);
        const componentRef = createComponent(SparqlJsonResultComponent, {
          environmentInjector: appRef.injector,
          hostElement: element,
        });
        componentRef.setInput('sparqlResult', data);
        appRef.attachView(componentRef.hostView);
        componentRef.changeDetectorRef.detectChanges();
      }
    },
  };
};
