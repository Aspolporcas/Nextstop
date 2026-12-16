// Página de demonstração/inspeção do mundo 3D (variante b). Não faz parte do app final.
import venue from '../data/venue.json';
import { createWorld } from './index.js';
import { mountDemo } from '../world-demo.js';
mountDemo(createWorld, venue);
