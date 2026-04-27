@echo off
:: ================================================================
:: get-reddit-token.bat
:: Helper script to obtain a Reddit OAuth2 refresh token.
:: Run this once, then paste the refresh token into your .env file.
:: ================================================================

echo.
echo ============================================================
echo  Reddit OAuth2 Token Helper
echo ============================================================
echo.
echo BEFORE RUNNING THIS SCRIPT:
echo   1. Go to https://www.reddit.com/prefs/apps
echo   2. Click "Create App" or "Create Another App"
echo   3. Name: RedditPostBot (or anything)
echo   4. App type: "script"
echo   5. Redirect URI: http://localhost:8080
echo   6. Click "Create App"
echo   7. Note your client_id (under the app name) and secret
echo.

set /p CLIENT_ID=Enter your Reddit Client ID: 
set /p CLIENT_SECRET=Enter your Reddit Client Secret: 
set /p REDDIT_USER=Enter your Reddit Username: 

echo.
echo ============================================================
echo  Step 1: Open this URL in your browser and ALLOW access:
echo ============================================================
echo.
echo https://www.reddit.com/api/v1/authorize?client_id=%CLIENT_ID%^&response_type=code^&state=random_state_string^&redirect_uri=http://localhost:8080^&duration=permanent^&scope=submit,identity
echo.
echo After clicking Allow, your browser will redirect to:
echo   http://localhost:8080/?state=random_state_string^&code=YOUR_CODE
echo.
echo Copy the "code" value from the URL (everything after "code=")
echo.

set /p AUTH_CODE=Paste the authorization code here: 

echo.
echo ============================================================
echo  Step 2: Exchanging code for refresh token...
echo ============================================================
echo.

:: Use PowerShell to make the HTTP request (available on Windows 10+)
powershell -Command ^
  "$creds = [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes('%CLIENT_ID%:%CLIENT_SECRET%'));" ^
  "$headers = @{ Authorization = 'Basic ' + $creds; 'User-Agent' = 'reddit-token-helper/1.0' };" ^
  "$body = 'grant_type=authorization_code&code=%AUTH_CODE%&redirect_uri=http://localhost:8080';" ^
  "$response = Invoke-RestMethod -Method Post -Uri 'https://www.reddit.com/api/v1/access_token' -Headers $headers -Body $body -ContentType 'application/x-www-form-urlencoded';" ^
  "Write-Host '';" ^
  "Write-Host '============================================================';" ^
  "Write-Host ' YOUR TOKENS (save these in your .env file):';" ^
  "Write-Host '============================================================';" ^
  "Write-Host '';" ^
  "Write-Host 'REDDIT_CLIENT_ID=%CLIENT_ID%';" ^
  "Write-Host 'REDDIT_CLIENT_SECRET=%CLIENT_SECRET%';" ^
  "Write-Host ('REDDIT_REFRESH_TOKEN=' + $response.refresh_token);" ^
  "Write-Host 'REDDIT_USERNAME=%REDDIT_USER%';" ^
  "Write-Host '';" ^
  "Write-Host 'Access token (short-lived, do NOT save):', $response.access_token;" ^
  "Write-Host '';"

echo.
echo ============================================================
echo  Done! Copy the REDDIT_REFRESH_TOKEN value into your .env
echo ============================================================
echo.
pause
