import * as os from 'os';
import { execSync } from 'child_process';
import { ProcessingMode, SystemProfile, ThermalState } from '../core/types.js';

export class SysReporter {
  private getOS(): string {
    return os.platform();
  }

  private getGPU(): 'NVENC' | 'Metal' | 'None' {
    const platform = this.getOS();
    if (platform === 'win32') return 'NVENC';
    if (platform === 'darwin') return 'Metal';
    return 'None';
  }

  private getCpuCores(): number {
    return os.cpus().length;
  }

  private getTotalMemoryGB(): number {
    return parseFloat((os.totalmem() / 1024 ** 3).toFixed(2));
  }

  private getThermalState(): ThermalState {
    if (os.platform() !== 'darwin') return 'nominal';
    try {
      const raw = execSync('sysctl -n kern.thermal_level', {
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'ignore'],
      }).trim();
      const level = parseInt(raw, 10);
      if (level >= 2) return 'critical';
      if (level >= 1) return 'serious';
      return 'nominal';
    } catch {
      return 'nominal';
    }
  }

  recommendMode(profile: SystemProfile): ProcessingMode {
    if (profile.thermalState === 'critical' || profile.thermalState === 'serious') {
      return 'SILENT';
    }
    if (profile.gpu !== 'None' || profile.cpuCores >= 8) return 'TURBO';
    return 'SILENT';
  }

  getSystemProfile(): SystemProfile {
    return {
      os: this.getOS(),
      cpuCores: this.getCpuCores(),
      totalMemoryGB: this.getTotalMemoryGB(),
      gpu: this.getGPU(),
      thermalState: this.getThermalState(),
    };
  }
}

