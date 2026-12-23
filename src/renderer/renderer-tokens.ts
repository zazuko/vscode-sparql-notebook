import { InjectionToken } from '@angular/core';
import { Prefixes } from './prefix.class';
import { BNodeShrinker } from './components/bnode-component/shrink-bnode';

export const PREFIXES_TOKEN = new InjectionToken<Prefixes>('SPARQL_PREFIXES');
export const BNODE_SHRINKER_TOKEN = new InjectionToken<BNodeShrinker>('SPARQL_BNODE_SHRINKER');
