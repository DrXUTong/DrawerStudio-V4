// Drawer Studio integration; local shortcut records only. No file deletion here.
use serde_json::{json, Value};
use std::{path::PathBuf, sync::Mutex};
use tauri::{Emitter, Manager, WebviewWindow, LogicalSize, PhysicalPosition};
static LOCK: Mutex<()> = Mutex::new(());
fn path(app: &tauri::AppHandle) -> Result<PathBuf,String> { let d=app.path().app_data_dir().map_err(|e|e.to_string())?; std::fs::create_dir_all(&d).map_err(|e|e.to_string())?; Ok(d.join("drawer-state.json")) }
fn initial()->Value { json!({"rev":0,"drawers":[{"id":"research","name":"科研软件","items":[]},{"id":"office","name":"办公软件","items":[]},{"id":"teaching","name":"教学资料","items":[]},{"id":"tools","name":"常用工具","items":[]}],"removed":[],"prefs":{"frame":"walnut","wood":"walnut","frameStyle":"classic","drawerStyle":"atelier","scale":100,"opacity":100,"hover":true,"openDelay":130,"closeDelay":320,"volume":25,"sound":true,"snap":true,"topmost":false}}) }
fn read(app:&tauri::AppHandle)->Result<Value,String>{let p=path(app)?; if !p.exists(){return Ok(initial())} let s=std::fs::read_to_string(p).map_err(|e|e.to_string())?; serde_json::from_str(&s).map_err(|e|e.to_string())}
fn write(app:&tauri::AppHandle, mut v:Value)->Result<Value,String>{let p=path(app)?; v["rev"]=json!(v["rev"].as_u64().unwrap_or(0)+1); let tmp=p.with_extension("tmp"); std::fs::write(&tmp,serde_json::to_vec_pretty(&v).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?; std::fs::rename(&tmp,&p).map_err(|e|e.to_string())?; let _=app.emit_to("drawer","drawer-state-changed",&v); let _=app.emit_to("main","drawer-shredder-prefs",&v["prefs"]); Ok(v)}
#[tauri::command] pub fn drawer_state(app:tauri::AppHandle)->Result<Value,String>{let _g=LOCK.lock().map_err(|e|e.to_string())?;read(&app)}
#[tauri::command] pub fn drawer_save(app:tauri::AppHandle,state:Value)->Result<Value,String>{let _g=LOCK.lock().map_err(|e|e.to_string())?;let old=read(&app)?;if state["rev"]!=old["rev"]{return Err("配置已变化，请刷新后重试".into())} if !state["drawers"].is_array()||!state["removed"].is_array()||!state["prefs"].is_object(){return Err("无效配置".into())} write(&app,state)}
#[tauri::command] pub fn drawer_remove(app:tauri::AppHandle,drawer_id:String,item_path:String,shred:bool)->Result<Value,String>{let _g=LOCK.lock().map_err(|e|e.to_string())?;let mut v=read(&app)?;let d=v["drawers"].as_array_mut().ok_or("抽屉配置错误")?.iter_mut().find(|d|d["id"].as_str()==Some(drawer_id.as_str())).ok_or("抽屉不存在")?;let name=d["name"].clone();let items=d["items"].as_array_mut().ok_or("收纳记录错误")?;let index=items.iter().position(|x|x.as_str()==Some(item_path.as_str())).ok_or("快捷方式不存在")?;items.remove(index);let id=format!("{}-{}",std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_err(|e|e.to_string())?.as_nanos(),v["rev"].as_u64().unwrap_or(0));let record=json!({"id":id,"drawerId":drawer_id,"drawerName":name,"path":item_path,"index":index});v["removed"].as_array_mut().ok_or("历史记录错误")?.push(record.clone());let saved=write(&app,v)?;if shred{if let Some(w)=app.get_webview_window("main"){let _=w.show();let _=w.emit("drawer-wake",());let _=w.emit("drawer-shred",record);}} Ok(saved)}
#[tauri::command] pub fn drawer_restore(app:tauri::AppHandle,id:String)->Result<Value,String>{let _g=LOCK.lock().map_err(|e|e.to_string())?;let mut v=read(&app)?;let history=v["removed"].as_array_mut().ok_or("历史记录错误")?;let i=history.iter().position(|x|x["id"].as_str()==Some(id.as_str())).ok_or("此记录已经恢复或清除")?;let record=history.remove(i);let ds=v["drawers"].as_array_mut().ok_or("抽屉配置错误")?;let did=record["drawerId"].as_str().unwrap_or("");let index=match ds.iter().position(|d|d["id"].as_str()==Some(did)){Some(i)=>i,None=>{ds.push(json!({"id":did,"name":record["drawerName"],"items":[]}));ds.len()-1}};let items=ds[index]["items"].as_array_mut().ok_or("收纳记录错误")?;if !items.contains(&record["path"]){let pos=(record["index"].as_u64().unwrap_or(0) as usize).min(items.len());items.insert(pos,record["path"].clone());}write(&app,v)}
#[tauri::command] pub fn drawer_show_shredder(app:tauri::AppHandle)->Result<(),String>{let w=app.get_webview_window("main").ok_or("碎纸机窗口不存在")?;w.show().map_err(|e|e.to_string())?;w.emit("drawer-wake",()).map_err(|e|e.to_string())}
// Free windows retain the closed cabinet's screen anchor even when the native
// window grows upwards. Store offset in physical pixels (per-monitor DPI).
static FREE_OFFSET_Y: std::sync::atomic::AtomicI32 = std::sync::atomic::AtomicI32::new(0);
use std::sync::atomic::Ordering;
#[tauri::command]
pub fn drawer_space(window:WebviewWindow,closed_height:f64)->Result<Value,String>{
 if window.label()!="drawer"{return Err("invalid window".into())}
 let p=window.outer_position().map_err(|e|e.to_string())?;
 let m=window.current_monitor().map_err(|e|e.to_string())?.ok_or("找不到当前显示器")?;
 let a=m.work_area();let scale=m.scale_factor();
 let y=p.y.saturating_add(FREE_OFFSET_Y.load(Ordering::SeqCst)) as f64;
 Ok(json!({"above":((y-a.position.y as f64)/scale).max(0.0),"below":((a.position.y as f64+a.size.height as f64-y)/scale-closed_height).max(0.0),"width":a.size.width as f64/scale,"height":a.size.height as f64/scale}))
}
#[tauri::command]
pub fn drawer_layout(window:WebviewWindow,width:f64,height:f64,topmost:bool,edge:String,inset:f64,free_offset_y:f64,persist:Option<bool>)->Result<(),String>{
 if window.label()!="drawer"{return Err("invalid window".into())}
 let mut w=width.clamp(100.0,4000.0);let mut h=height.clamp(60.0,4000.0);
 let monitor=window.current_monitor().map_err(|e|e.to_string())?;
 let old=window.outer_position().map_err(|e|e.to_string())?;
 let anchor_y=old.y.saturating_add(FREE_OFFSET_Y.load(Ordering::SeqCst));
 if let Some(ref m)=monitor{let a=m.work_area();let s=m.scale_factor();w=w.min(a.size.width as f64/s);h=h.min(a.size.height as f64/s);}
 if let Some(m)=monitor{let a=m.work_area();let s=m.scale_factor();let pad=(inset.clamp(0.0,30.0)*s).round() as i32;
 let ww=(w*s).round() as i32;let hh=(h*s).round() as i32;let l=a.position.x;let t=a.position.y;let r=l+a.size.width as i32;let b=t+a.size.height as i32;
 let offset=if edge=="free"{(free_offset_y.clamp(0.0,h)*s).round() as i32}else{0};
 let mut x=old.x.clamp(l,(r-ww).max(l));let mut y=anchor_y.saturating_sub(offset).clamp(t,(b-hh).max(t));
 match edge.as_str(){"top"=>y=t-pad,"bottom"=>y=b-hh+pad,"left"=>x=l-pad,"right"=>x=r-ww+pad,_=>{}}
 #[cfg(windows)] {
 let hwnd=window.hwnd().map_err(|e|e.to_string())?.0 as isize;
 // One native geometry transaction; do not separately resize and reposition.
 if unsafe{SetWindowPos(hwnd,0,x,y,ww,hh,0x0014)}==0 {return Err("无法调整窗口尺寸与位置".into())}
 }
 #[cfg(not(windows))] {window.set_size(LogicalSize::new(w,h)).map_err(|e|e.to_string())?;window.set_position(PhysicalPosition::new(x,y)).map_err(|e|e.to_string())?;}
 FREE_OFFSET_Y.store(offset,Ordering::SeqCst);
 // Save the cabinet anchor, never the transient expanded window origin.
 let saved_y=y+offset;
 if persist.unwrap_or(true){save_pos(&window,x,saved_y);}
 }else{window.set_size(LogicalSize::new(w,h)).map_err(|e|e.to_string())?;FREE_OFFSET_Y.store(0,Ordering::SeqCst);}
 if persist.unwrap_or(true){window.set_always_on_top(topmost).map_err(|e|e.to_string())}else{Ok(())}
}
fn save_pos(window:&WebviewWindow,x:i32,y:i32){if let Ok(p)=path(window.app_handle()){let _=std::fs::write(p.with_file_name("drawer-position.json"),json!({"x":x,"y":y}).to_string());}}
#[tauri::command] pub fn drawer_hide_shredder(app:tauri::AppHandle)->Result<(),String>{let w=app.get_webview_window("main").ok_or("碎纸机窗口不存在")?;super::set_edge_watch(false);w.hide().map_err(|e|e.to_string())}
#[tauri::command] pub fn drawer_move(window:WebviewWindow,dx:f64,dy:f64,snap:bool)->Result<(),String>{if window.label()!="drawer"{return Err("invalid window".into())}let p=window.outer_position().map_err(|e|e.to_string())?;let s=window.scale_factor().map_err(|e|e.to_string())?;let mut x=p.x+(dx*s).round() as i32;let mut y=p.y+(dy*s).round() as i32;if snap {if let Ok(Some(m))=window.current_monitor(){let a=m.work_area();if (y-a.position.y).abs()<=(24.0*s) as i32{y=a.position.y;}let sz=window.outer_size().map_err(|e|e.to_string())?;x=x.clamp(a.position.x,(a.position.x+a.size.width as i32-sz.width as i32).max(a.position.x));}}window.set_position(PhysicalPosition::new(x,y)).map_err(|e|e.to_string())?;if let Ok(p)=path(window.app_handle()){let _=std::fs::write(p.with_file_name("drawer-position.json"),json!({"x":x,"y":y}).to_string());}Ok(())}
pub fn restore_position(window:&WebviewWindow){if let Ok(p)=path(window.app_handle()){if let Ok(s)=std::fs::read_to_string(p.with_file_name("drawer-position.json")){if let Ok(v)=serde_json::from_str::<Value>(&s){if let (Some(x),Some(y))=(v["x"].as_i64(),v["y"].as_i64()){if let Ok(monitors)=window.available_monitors(){if monitors.iter().any(|m|{let a=m.work_area();x>=a.position.x as i64-(32.0*m.scale_factor()).ceil() as i64 && x<(a.position.x as i64+a.size.width as i64) && y>=a.position.y as i64-(32.0*m.scale_factor()).ceil() as i64 && y<(a.position.y as i64+a.size.height as i64)}){let _=window.set_position(PhysicalPosition::new(x as i32,y as i32));}}}}}}}
// Windows cursor coordinates and window positions are both physical pixels.
// Use native cursor polling to avoid lost pointerup events outside a transparent webview.
#[cfg(windows)]
#[repr(C)]
struct DragPoint { x: i32, y: i32 }
#[cfg(windows)]
#[link(name="user32")]
extern "system" {
    fn GetCursorPos(point: *mut DragPoint) -> i32;
    fn GetAsyncKeyState(vkey: i32) -> i16;
    fn GetSystemMetrics(index: i32) -> i32;
    fn SetWindowPos(hwnd:isize,after:isize,x:i32,y:i32,cx:i32,cy:i32,flags:u32)->i32;
}
#[cfg(windows)]
fn drag_cursor() -> Result<DragPoint,String> {
    let mut p = DragPoint{x:0,y:0};
    if unsafe{GetCursorPos(&mut p)} == 0 {return Err("无法读取鼠标位置".into())}
    Ok(p)
}
#[cfg(windows)]
fn drag_windows(window:WebviewWindow,snap:bool,top_inset:f64,edge:String)->Result<String,String>{
 let button=if unsafe{GetSystemMetrics(23)}!=0{2}else{1};let down=||unsafe{GetAsyncKeyState(button)}<0;
 if !down(){return Ok(edge)}
 let start=drag_cursor()?;let origin=window.outer_position().map_err(|e|e.to_string())?;let sz=window.outer_size().map_err(|e|e.to_string())?;
 let hwnd=window.hwnd().map_err(|e|e.to_string())?.0 as isize;let mut last=(origin.x,origin.y);let mut moved=false;
 while down(){let p=drag_cursor()?;let dx=p.x.saturating_sub(start.x);let dy=p.y.saturating_sub(start.y);if dx.abs()>2||dy.abs()>2{moved=true;}
 if moved{let target=(origin.x.saturating_add(dx),origin.y.saturating_add(dy));if target!=last{let ok=unsafe{SetWindowPos(hwnd,0,target.0,target.1,0,0,0x0015)};if ok==0{window.set_position(PhysicalPosition::new(target.0,target.1)).map_err(|e|e.to_string())?;}last=target;}}
 std::thread::sleep(std::time::Duration::from_millis(12));}
 if !moved{return Ok(edge)}
 let c=drag_cursor()?;let mut x=origin.x.saturating_add(c.x.saturating_sub(start.x));let mut y=origin.y.saturating_add(c.y.saturating_sub(start.y));let mut result="free".to_string();
 let monitors=window.available_monitors().map_err(|e|e.to_string())?;
 let target=monitors.into_iter().find(|m|{let a=m.position();let z=m.size();c.x>=a.x&&c.x<a.x+z.width as i32&&c.y>=a.y&&c.y<a.y+z.height as i32}).or_else(||window.current_monitor().ok().flatten());
 if let Some(m)=target{let a=m.work_area();let s=m.scale_factor();let pad=(top_inset.clamp(0.0,30.0)*s).round() as i32;let limit=(24.0*s).round() as i32;let l=a.position.x;let t=a.position.y;let r=l+a.size.width as i32;let b=t+a.size.height as i32;let w=sz.width as i32;let h=sz.height as i32;
 // Compare the visible edge of the cabinet and the pointer, not the transparent padding.
 let candidates=[("top",(y+pad-t).abs().min((c.y-t).abs())),("bottom",(y+h-pad-b).abs().min((c.y-b).abs())),("left",(x+pad-l).abs().min((c.x-l).abs())),("right",(x+w-pad-r).abs().min((c.x-r).abs()))];
 if snap{if let Some((name,d))=candidates.iter().min_by_key(|(_,d)|*d){if *d<=limit{result=(*name).to_string();}}}
 x=x.clamp(l,(r-w).max(l));y=y.clamp(t,(b-h).max(t));match result.as_str(){"top"=>y=t-pad,"bottom"=>y=b-h+pad,"left"=>x=l-pad,"right"=>x=r-w+pad,_=>{}}
 }
 window.set_position(PhysicalPosition::new(x,y)).map_err(|e|e.to_string())?;save_pos(&window,x,y.saturating_add(FREE_OFFSET_Y.load(Ordering::SeqCst)));Ok(result)
}
#[tauri::command]
pub async fn drawer_drag(window:WebviewWindow,snap:bool,top_inset:f64,edge:String)->Result<String,String>{
 if window.label()!="drawer"{return Err("invalid window".into())}
 #[cfg(windows)] {tauri::async_runtime::spawn_blocking(move||drag_windows(window,snap,top_inset,edge)).await.map_err(|e|e.to_string())?}
 #[cfg(not(windows))] {let _=(snap,top_inset);window.start_dragging().map_err(|e|e.to_string())?;Ok(edge)}
}
// Mouse release fallback for internal shortcut dragging. Coordinates are WebView logical pixels.
#[tauri::command]
pub fn drawer_pointer_state(window:WebviewWindow)->Result<Value,String>{
 if window.label()!="drawer"{return Err("invalid window".into())}
 #[cfg(windows)] {
  let c=drag_cursor()?;let origin=window.inner_position().map_err(|e|e.to_string())?;let scale=window.scale_factor().map_err(|e|e.to_string())?;
  let button=if unsafe{GetSystemMetrics(23)}!=0{2}else{1};let down=unsafe{GetAsyncKeyState(button)}<0;
  Ok(json!({"x":(c.x-origin.x) as f64/scale,"y":(c.y-origin.y) as f64/scale,"down":down}))
 }
 #[cfg(not(windows))] {Err("native pointer tracking is only available on Windows".into())}
}
#[tauri::command] pub fn drawer_autostart(app:tauri::AppHandle,enabled:Option<bool>)->Result<bool,String>{use tauri_plugin_autostart::ManagerExt;let m=app.autolaunch();if let Some(on)=enabled{if !super::can_autostart(){return Err("请先安装发行版再启用开机启动".into())}if on{m.enable().map_err(|e|e.to_string())?}else{m.disable().map_err(|e|e.to_string())?}}let now=m.is_enabled().map_err(|e|e.to_string())?;if let Some(t)=app.try_state::<super::AutostartMenu>(){let _=t.0.set_checked(now);}Ok(now)}
#[tauri::command] pub fn drawer_launch(item_path:String)->Result<(),String>{if !std::path::Path::new(&item_path).exists(){return Err("原文件不存在".into())}
#[cfg(windows)] {use std::os::windows::ffi::OsStrExt;#[link(name="shell32")]extern "system"{fn ShellExecuteW(hwnd:isize,op:*const u16,file:*const u16,params:*const u16,dir:*const u16,show:i32)->isize;}let w:Vec<u16>=std::ffi::OsStr::new(&item_path).encode_wide().chain(Some(0)).collect();let result=unsafe{ShellExecuteW(0,std::ptr::null(),w.as_ptr(),std::ptr::null(),std::ptr::null(),1)};if result<=32{return Err(format!("Windows 打开失败：{result}"))}Ok(())}
#[cfg(not(windows))] {let cmd=if cfg!(target_os="macos"){"open"}else{"xdg-open"};std::process::Command::new(cmd).arg(item_path).spawn().map_err(|e|e.to_string())?;Ok(())}}
#[tauri::command] pub async fn drawer_icon(item_path:String)->Result<String,String>{
#[cfg(windows)] {tauri::async_runtime::spawn_blocking(move||{use std::os::windows::process::CommandExt;let script=r#"$p=$env:DRAWER_ICON_PATH; Add-Type -AssemblyName System.Drawing; if($p.EndsWith('.lnk',[StringComparison]::OrdinalIgnoreCase)){ $s=(New-Object -ComObject WScript.Shell).CreateShortcut($p); if(Test-Path -LiteralPath $s.TargetPath){$p=$s.TargetPath} }; if(!(Test-Path -LiteralPath $p -PathType Leaf)){exit 1}; $i=[Drawing.Icon]::ExtractAssociatedIcon($p); if($null -eq $i){exit 1}; $b=$i.ToBitmap(); $m=New-Object IO.MemoryStream; $b.Save($m,[Drawing.Imaging.ImageFormat]::Png); [Convert]::ToBase64String($m.ToArray()); $m.Dispose(); $b.Dispose(); $i.Dispose()"#;let o=std::process::Command::new("powershell.exe").args(["-NoProfile","-NonInteractive","-Command",script]).env("DRAWER_ICON_PATH",item_path).creation_flags(0x08000000).output().map_err(|e|e.to_string())?;if !o.status.success(){return Err("无图标".into())}Ok(format!("data:image/png;base64,{}",String::from_utf8_lossy(&o.stdout).trim()))}).await.map_err(|e|e.to_string())?}
#[cfg(not(windows))] {let _=item_path;Err("无图标".into())}}

// Explicit toolbar exit, matching the native tray Quit operation.
#[tauri::command]
pub fn drawer_exit_app(window: WebviewWindow) -> Result<(), String> {
    if window.label() != "drawer" { return Err("invalid window".into()); }
    window.app_handle().exit(0);
    Ok(())
}

// Native Windows Save As; no browser downloads or new Cargo dependencies.
#[tauri::command]
pub async fn drawer_backup(window:WebviewWindow,audio:Value)->Result<Option<String>,String>{
 if window.label()!="drawer"{return Err("invalid window".into())}
 #[cfg(windows)] {
 let app=window.app_handle().clone();
 tauri::async_runtime::spawn_blocking(move||{
  use std::os::windows::process::CommandExt;
  let mut data={let _g=LOCK.lock().map_err(|e|e.to_string())?;read(&app)?};
  let p=path(&app)?;
  if let Ok(text)=std::fs::read_to_string(p.with_file_name("drawer-position.json")){if let Ok(pos)=serde_json::from_str::<Value>(&text){data["position"]=pos;}}
  data["customAudio"]=audio;
  data["backupFormat"]=json!(1);
  let tmp=p.with_file_name(format!("backup-{}-{}.tmp",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_err(|e|e.to_string())?.as_nanos()));
  std::fs::write(&tmp,serde_json::to_vec_pretty(&data).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;
  let script=r#"$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); Add-Type -AssemblyName System.Windows.Forms; $d=New-Object System.Windows.Forms.SaveFileDialog; $d.Title='Drawer Studio - Save backup'; $d.Filter='JSON (*.json)|*.json'; $d.DefaultExt='json'; $d.AddExtension=$true; $d.OverwritePrompt=$true; $d.InitialDirectory=[Environment]::GetFolderPath('MyDocuments'); $d.FileName=('DrawerStudio-backup-'+(Get-Date -Format 'yyyy-MM-dd')+'.json'); $owner=New-Object System.Windows.Forms.Form; $owner.ShowInTaskbar=$false; $owner.TopMost=$true; $owner.Opacity=0; $owner.Show(); try {if($d.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK){[IO.File]::Copy($env:DRAWER_BACKUP_TEMP,$d.FileName,$true); [Console]::WriteLine($d.FileName)}} finally {$owner.Close();$owner.Dispose();$d.Dispose()}"#;
  let result=std::process::Command::new("powershell.exe").args(["-NoProfile","-STA","-NonInteractive","-Command",script]).env("DRAWER_BACKUP_TEMP",&tmp).creation_flags(0x08000000).output();
  let _=std::fs::remove_file(&tmp);
  let out=result.map_err(|e|format!("无法打开保存对话框：{e}"))?;
  if !out.status.success(){return Err(format!("备份保存失败：{}",String::from_utf8_lossy(&out.stderr).trim()))}
  let name=String::from_utf8_lossy(&out.stdout).trim().to_string();
  if name.is_empty(){Ok(None)}else{Ok(Some(name))}
 }).await.map_err(|e|e.to_string())?
 }
 #[cfg(not(windows))] {let _=audio;Err("原生备份目前仅支持 Windows".into())}
}
#[tauri::command]
pub fn drawer_restore_anchor(window:WebviewWindow,x:i32,y:i32)->Result<(),String>{
 if window.label()!="drawer"{return Err("invalid window".into())}
 let monitors=window.available_monitors().map_err(|e|e.to_string())?;
 if monitors.iter().any(|m|{let a=m.work_area();x>=a.position.x-32&&x<a.position.x+a.size.width as i32&&y>=a.position.y-32&&y<a.position.y+a.size.height as i32}){
 let offset=FREE_OFFSET_Y.load(Ordering::SeqCst);window.set_position(PhysicalPosition::new(x,y-offset)).map_err(|e|e.to_string())?;save_pos(&window,x,y);
 }
 Ok(())
}
