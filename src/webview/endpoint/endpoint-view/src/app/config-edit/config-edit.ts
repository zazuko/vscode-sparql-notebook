import {
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  linkedSignal,
  ChangeDetectionStrategy
} from '@angular/core';
import {
  AbstractControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { Connection, EndpointConfigurationV1, EndpointConfigurationV1WithPassword } from '../service/connection';
import { toSignal } from '@angular/core/rxjs-interop';

function endpointUrlValidator(allowedProtocols: string[]): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    const value = (control.value ?? '').toString().trim();
    if (!value) {
      return null;
    }
    try {
      const parsed = new URL(value);
      if (!allowedProtocols.includes(parsed.protocol)) {
        return { invalidProtocol: true };
      }
      if (parsed.username || parsed.password) {
        return { embeddedCredentials: true };
      }
      if (parsed.protocol === 'file:' && (!parsed.pathname || parsed.pathname === '/')) {
        return { invalidUrl: true };
      }
      return null;
    } catch {
      return { invalidUrl: true };
    }
  };
}

@Component({
  selector: 'app-config-edit',
  imports: [ReactiveFormsModule],
  templateUrl: './config-edit.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './config-edit.scss'
})
export class ConfigEdit {
  config = input.required<EndpointConfigurationV1>();
  onCancel = output<void>();
  onSave = output<Partial<EndpointConfigurationV1WithPassword>>();
  readonly #fb = inject(NonNullableFormBuilder);
  readonly #connectionService = inject(Connection);

  hasUpdateEndpoint = signal<boolean>(false);

  showPasswordInput = signal<boolean>(false);
  showUpdatePassword = signal<boolean>(false);
  showQleverUpdateToken = signal<boolean>(false);

  readonly form = this.#fb.group({
    name: this.#fb.control('', { validators: [Validators.required] }),
    endpointURL: this.#fb.control('', {
      validators: [Validators.required, endpointUrlValidator(['http:', 'https:', 'file:'])]
    }),
    user: this.#fb.control('', { validators: [] }),
    password: this.#fb.control('', { validators: [] }),
    isQLever: this.#fb.control(false),
    updateEndpointURL: this.#fb.control('', { validators: [] }),
    updateUser: this.#fb.control('', { validators: [] }),
    updatePassword: this.#fb.control('', { validators: [] }),
    qleverUpdateToken: this.#fb.control('', { validators: [] }),
  });


  // Local state as signals
  readonly isQLever = toSignal(this.form.controls.isQLever.valueChanges);
  readonly endpointURL = toSignal(this.form.controls.endpointURL.valueChanges, { initialValue: '' });
  readonly isFileEndpoint = computed(() => {
    const url = (this.endpointURL() ?? '').trim().toLowerCase();
    return url.startsWith('file:');
  });

  #lastHandledFileSeq = 0;

  constructor() {
    this.#lastHandledFileSeq = this.#connectionService.selectedFile()?.seq ?? 0;

    effect(() => {
      const config = this.config();
      this.form.patchValue(config);
      const updateEndpointURL = config.updateEndpointURL;
      if (updateEndpointURL && !this.isFileEndpoint()) {
        this.hasUpdateEndpoint.set(true);
      }
    });

    effect(() => {
      const selected = this.#connectionService.selectedFile();
      if (selected && selected.seq > this.#lastHandledFileSeq) {
        this.#lastHandledFileSeq = selected.seq;
        this.form.controls.endpointURL.setValue(selected.url);
        this.form.controls.endpointURL.markAsTouched();
        this.form.controls.endpointURL.markAsDirty();
      }
    });

    effect(() => {
      const isFileEndpoint = this.isFileEndpoint();
      const isQLever = this.isQLever() ?? false;
      const hasUpdateEndpoint = this.hasUpdateEndpoint();

      if (isFileEndpoint) {
        if (hasUpdateEndpoint) {
          this.hasUpdateEndpoint.set(false);
        }
        this.form.patchValue({ isQLever: false, user: '', password: '' }, { emitEvent: false });
        this.updateFormValidatorsAndValues('NoUpdateEndpoint');
        return;
      }

      if (isQLever && hasUpdateEndpoint) {
        this.updateFormValidatorsAndValues('QleverUpdateEndpoint');
        return;
      }

      if (hasUpdateEndpoint) {
        this.updateFormValidatorsAndValues("DefaultUpdateEndpoint");
        return;
      }

      this.updateFormValidatorsAndValues('NoUpdateEndpoint');
    });
  }

  browseFile() {
    this.#connectionService.browseFile();
  }

  addWriteEndpoint() {
    this.hasUpdateEndpoint.set(true);
  }

  removeWriteEndpoint() {
    this.hasUpdateEndpoint.set(false);
  }

  cancelEdit() {
    this.onCancel.emit();
  }

  saveConfig() {
    if (this.form.valid) {
      const config = this.config();
      // Only include touched fields from the form
      const touched: Record<string, any> = {};
      Object.entries(this.form.controls).forEach(([key, control]) => {
        if (control.touched) {
          touched[key] = control.value;
        }
      });
      const newConfig: Partial<EndpointConfigurationV1WithPassword> = { ...config, ...touched };
      if (this.isFileEndpoint()) {
        newConfig.user = '';
        newConfig.isQLever = false;
        newConfig.updateEndpointURL = '';
        newConfig.updateUser = '';
        delete newConfig.password;
        delete newConfig.updatePassword;
        delete newConfig.qleverUpdateToken;
      }
      this.onSave.emit(newConfig);
    }
  }


  updateFormValidatorsAndValues(validatorMode: 'NoUpdateEndpoint' | 'QleverUpdateEndpoint' | 'DefaultUpdateEndpoint'): void {
    if (validatorMode === 'QleverUpdateEndpoint') {
      this.form.controls.qleverUpdateToken.clearValidators();
      this.form.controls.updateEndpointURL.setValidators([Validators.required, endpointUrlValidator(['http:', 'https:'])]);
      this.form.controls.updateUser.clearValidators();
      this.form.controls.updatePassword.clearValidators();

      this.form.patchValue({
        updateEndpointURL: this.config().updateEndpointURL,
        updateUser: '',
        updatePassword: '',
        qleverUpdateToken: ''
      });
      this.form.controls['updateEndpointURL'].markAsTouched();

    } else if (validatorMode === 'DefaultUpdateEndpoint') {
      this.form.controls.qleverUpdateToken.clearValidators();
      this.form.controls.updateEndpointURL.setValidators([Validators.required, endpointUrlValidator(['http:', 'https:'])]);
      this.form.controls.updateUser.clearValidators();
      this.form.controls.updatePassword.clearValidators();

      this.form.patchValue({
        updateEndpointURL: this.config().updateEndpointURL ?? '',
        updateUser: this.config().updateUser ?? '',
        updatePassword: '',
        qleverUpdateToken: ''
      });
      this.form.controls['updateEndpointURL'].markAsTouched();
      this.form.controls['updateUser'].markAsTouched();

    } else if (validatorMode === 'NoUpdateEndpoint') {
      this.form.controls.qleverUpdateToken.clearValidators();
      this.form.controls.updateEndpointURL.clearValidators();
      this.form.controls.updateUser.clearValidators();
      this.form.controls.updatePassword.clearValidators();

      this.form.patchValue({
        updateEndpointURL: '',
        updateUser: '',
        updatePassword: '',
        qleverUpdateToken: ''
      });
      this.form.controls['qleverUpdateToken'].markAsTouched();
      this.form.controls['updateEndpointURL'].markAsTouched();
      this.form.controls['updateUser'].markAsTouched();
      this.form.controls['updatePassword'].markAsTouched();
    }

  }

}
