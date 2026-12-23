import { Component, inject, signal, computed, ChangeDetectionStrategy } from '@angular/core';

import { Connection, EndpointConfigurationV1 } from './service/connection';
import { ConfigEdit } from "./config-edit/config-edit";

@Component({
  selector: 'app-root',
  imports: [ConfigEdit],
  templateUrl: './app.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './app.scss'
})
export class App {
  protected readonly title = signal('endpoint-view');
  connectionService = inject(Connection);

  showEditForm = signal(false);
  formName = signal('');
  formEndpointURL = signal('');
  formUser = signal('');
  formPasswordKey = signal('');

  openEditForm() {
    this.showEditForm.set(true);
  };

  closeEditForm = () => {
    this.showEditForm.set(false);
  };

  saveEditForm(event: Partial<EndpointConfigurationV1>) {
    this.showEditForm.set(false);
    this.connectionService.updateConnection(event);
  };
}
