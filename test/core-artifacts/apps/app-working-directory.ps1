# Working-directory probe for app-working-directory.spec.json (ADR 01309).
# The spec launches it with `-File app-working-directory.ps1`, a path relative to the
# app's working directory, so it only starts when the folder is right. It writes that
# folder to a file, then shows a window for the Windows app driver to attach to.
(Get-Location).Path | Out-File -Encoding ascii app-working-directory.cwd.txt
Add-Type -AssemblyName System.Windows.Forms
$form = New-Object System.Windows.Forms.Form
$form.Text = 'Working directory probe'
$label = New-Object System.Windows.Forms.Label
$label.Text = 'probe ready'
$label.AutoSize = $true
$form.Controls.Add($label)
[void]$form.ShowDialog()
