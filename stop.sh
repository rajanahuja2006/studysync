#!/bin/bash
# Stop StudySync servers (ports 3001, 3002, 3443, 3444)
echo "Stopping StudySync servers..."
lsof -ti:3001,3002,3443,3444 | xargs kill -9 2>/dev/null && echo "✓ Servers stopped" || echo "No servers running"
