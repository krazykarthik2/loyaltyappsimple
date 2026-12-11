using System;
using System.Diagnostics;
using System.IO;
using Microsoft.Win32;

class LoyaltyRewardSetup
{
    static readonly string RepoUrl = "https://github.com/krazykarthik2/loyaltyappsimple.git";
    static readonly string InstallDir = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "LoyaltyRewardApp"
    );

    static void Main(string[] args)
    {
        Console.WriteLine("=== Blade & Co. Loyalty Reward Installer & Updater ===");
        bool isStartupWorker = args.Length > 0 && args[0] == "--worker";

        try
        {
            EnsureInstalledAndUpdated();
            RegisterStartupWorker();
            StartBackend();

            if (!isStartupWorker)
            {
                Console.WriteLine("Running at http://localhost:3000/");
                Console.WriteLine("Startup worker registered. You can close this window.");
            }
        }
        catch (Exception ex)
        {
            Console.WriteLine("Error: " + ex.Message);
            if (!isStartupWorker) Console.ReadLine();
        }
    }

    static void EnsureInstalledAndUpdated()
    {
        if (!Directory.Exists(Path.Combine(InstallDir, ".git")))
        {
            Console.WriteLine("Installing from GitHub into " + InstallDir + "...");
            if (Directory.Exists(InstallDir)) Directory.Delete(InstallDir, true);
            Run("git", "clone \"" + RepoUrl + "\" \"" + InstallDir + "\"", Environment.CurrentDirectory);
            Run("npm", "install --omit=dev", Path.Combine(InstallDir, "backend"));
        }
        else
        {
            Console.WriteLine("Checking GitHub for updates...");
            string localHead = RunOutput("git", "rev-parse HEAD", InstallDir).Trim();
            Run("git", "fetch origin main", InstallDir);
            string remoteHead = RunOutput("git", "rev-parse origin/main", InstallDir).Trim();

            if (localHead != remoteHead)
            {
                Console.WriteLine("Newer version found! Updating and rebuilding...");
                Run("git", "pull origin main", InstallDir);
                Run("npm", "install --omit=dev", Path.Combine(InstallDir, "backend"));
            }
            else
            {
                Console.WriteLine("Already up to date.");
            }
        }
    }

    static void RegisterStartupWorker()
    {
        string exePath = Process.GetCurrentProcess().MainModule.FileName;
        string targetExe = Path.Combine(InstallDir, "LoyaltyRewardWorker.exe");
        if (!string.Equals(exePath, targetExe, StringComparison.OrdinalIgnoreCase))
        {
            File.Copy(exePath, targetExe, true);
        }

        using (RegistryKey key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run", true))
        {
            if (key != null)
            {
                key.SetValue("LoyaltyRewardWorker", "\"" + targetExe + "\" --worker");
            }
        }
    }

    static void StartBackend()
    {
        var psi = new ProcessStartInfo
        {
            FileName = "node",
            Arguments = "server.js",
            WorkingDirectory = Path.Combine(InstallDir, "backend"),
            UseShellExecute = false,
            CreateNoWindow = true
        };
        Process.Start(psi);
    }

    static void Run(string file, string args, string cwd)
    {
        var psi = new ProcessStartInfo(file, args)
        {
            WorkingDirectory = cwd,
            UseShellExecute = false
        };
        var p = Process.Start(psi);
        p.WaitForExit();
        if (p.ExitCode != 0) throw new Exception(file + " " + args + " exited with code " + p.ExitCode);
    }

    static string RunOutput(string file, string args, string cwd)
    {
        var psi = new ProcessStartInfo(file, args)
        {
            WorkingDirectory = cwd,
            UseShellExecute = false,
            RedirectStandardOutput = true
        };
        var p = Process.Start(psi);
        string output = p.StandardOutput.ReadToEnd();
        p.WaitForExit();
        return output;
    }
}
