; Inno Setup 6 Script for PrintSaaS Local Print Agent
; Compiles standard Windows Setup executable (PrintSaaS-Agent-Setup-v2.1.exe)

#define MyAppName "PrintSaaS Local Print Agent"
#define MyAppVersion "2.1.0"
#define MyAppPublisher "PrintSaaS Technologies"
#define MyAppURL "https://printsaas.com"
#define MyAppExeName "start-agent.bat"

[Setup]
AppId={{9F82A4B1-D42A-4D78-9B21-7A5E1C8240F2}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}
AppUpdatesURL={#MyAppURL}
DefaultDirName={localappdata}\Programs\PrintSaaS Agent
DefaultGroupName={#MyAppName}
AllowNoIcons=yes
OutputDir=dist
OutputBaseFilename=PrintSaaS-Agent-Setup-v2.1
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
PrivilegesRequired=lowest
DisableProgramGroupPage=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked
Name: "startwithwindows"; Description: "Start PrintSaaS Agent automatically on Windows startup"; GroupDescription: "Windows Integration:"

[Files]
; Agent Application Files
Source: "..\\agent.js"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\\config.js"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\\printService.js"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\\package.json"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\\start-agent.bat"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\\src\\*"; DestDir: "{app}\\src"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\\bin\\SumatraPDF.exe"; DestDir: "{app}\\bin"; Flags: ignoreversion
Source: "..\\node_modules\\*"; DestDir: "{app}\\node_modules"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"
Name: "{group}\Reconfigure Agent Credentials"; Filename: "{app}\{#MyAppExeName}"; Parameters: "--setup"; WorkingDir: "{app}"
Name: "{group}\Uninstall {#MyAppName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon; WorkingDir: "{app}"

[Registry]
; Windows Automatic Startup Key
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "PrintSaaSAgent"; ValueData: """{app}\start-agent.bat"""; Flags: uninsdeletevalue; Tasks: startwithwindows

[Run]
Filename: "{app}\{#MyAppExeName}"; Parameters: "--setup"; Description: "Pair and launch PrintSaaS Agent now"; Flags: postinstall shellexec skipifsilent

[UninstallRun]
; Stop any running agent instance before uninstalling
Filename: "taskkill.exe"; Parameters: "/F /FI ""WINDOWTITLE eq PrintSaaS Agent*"""; Flags: runhidden
