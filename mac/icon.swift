import Foundation
import CoreGraphics
import ImageIO
let dest=URL(fileURLWithPath:CommandLine.arguments[1],isDirectory:true)
try FileManager.default.createDirectory(at:dest,withIntermediateDirectories:false)
func color(_ n:Int,_ a:CGFloat=1)->CGColor{CGColor(red:CGFloat((n>>16)&255)/255,green:CGFloat((n>>8)&255)/255,blue:CGFloat(n&255)/255,alpha:a)}
for size in [16,32,128,256,512] {
    for factor in [1,2] {
        let side=size*factor, scale=CGFloat(side)/1024
        let ctx=CGContext(data:nil,width:side,height:side,bitsPerComponent:8,bytesPerRow:0,space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue)!
        ctx.scaleBy(x:scale,y:scale)
        let frame=CGRect(x:90,y:90,width:844,height:844)
        let edge=CGPath(roundedRect:frame,cornerWidth:195,cornerHeight:195,transform:nil)
        ctx.saveGState()
        ctx.setShadow(offset:CGSize(width:0,height:-15),blur:22,color:color(0x111524,0.32))
        ctx.setFillColor(color(0x2c365b));ctx.addPath(edge);ctx.fillPath()
        ctx.restoreGState()
        ctx.addPath(edge);ctx.clip()
        func gradient(_ colors:[Int],_ from:Int,_ to:Int){
            let g=CGGradient(colorsSpace:CGColorSpaceCreateDeviceRGB(),colors:colors.map{color($0)} as CFArray,locations:nil)!
            ctx.drawLinearGradient(g,start:CGPoint(x:0,y:from),end:CGPoint(x:0,y:to),options:[])
        }
        gradient([0x2c3057,0x606092,0xb891a4,0xf1c1a0],935,385)
        let center=CGPoint(x:396,y:671)
        let glow=CGGradient(colorsSpace:CGColorSpaceCreateDeviceRGB(),colors:[color(0xfadc97,0.98),color(0xfadc97,0)] as CFArray,locations:nil)!
        ctx.drawRadialGradient(glow,startCenter:center,startRadius:50,endCenter:center,endRadius:238,options:[])
        ctx.setFillColor(color(0xffe1a9));ctx.fillEllipse(in:CGRect(x:303,y:578,width:186,height:186))
        func line(_ points:[CGPoint],_ width:CGFloat,_ col:CGColor){
            ctx.setStrokeColor(col);ctx.setLineWidth(width);ctx.setLineCap(.round);ctx.setLineJoin(.round)
            ctx.addLines(between:points);ctx.strokePath()
        }
        func ridge(_ a:[Int],_ col:Int) {
            var points=[CGPoint(x:60,y:370)]
            for i in a.indices{points.append(CGPoint(x:60+i*920/(a.count-1),y:a[i]))}
            points.append(CGPoint(x:980,y:370));ctx.addLines(between:points);ctx.closePath();ctx.setFillColor(color(col));ctx.fillPath()
        }
        ridge([604,620,553,526,548,486,498,555,580,628,595,649,605],0x6c6890)
        ridge([639,560,587,534,466,450,479,465,513,498,570,606,650,722],0x454d72)
        ridge([688,561,507,498,447,432,426,430,440,471,486,520,615,637],0x293b59)
        gradient([0x8084a2,0x44597a,0x1e324e],421,74)
        for i in 0..<32 {
            let y=413-i*10,x=390+Int(sin(Double(i*17))*42),w=20+(32-i)*2+i%7*6
            line([CGPoint(x:x-w,y:y),CGPoint(x:x+w,y:y+2)],CGFloat(3+i%5),color(0xf6d4a3,0.30+CGFloat(i%5)*0.10))
        }
        let check=[CGPoint(x:295,y:460),CGPoint(x:458,y:295),CGPoint(x:779,y:696)]
        line(check.map{CGPoint(x:$0.x,y:$0.y-12)},92,color(0x142137,0.34));line(check,81,color(0xfff1cd))
        ctx.setStrokeColor(color(0xffefcf,0.35));ctx.setLineWidth(9);ctx.addPath(edge);ctx.strokePath()
        let url=dest.appendingPathComponent("icon_\(size)x\(size)"+(factor==2 ? "@2x":"")+".png")
        let out=CGImageDestinationCreateWithURL(url as CFURL,"public.png" as CFString,1,nil)!
        CGImageDestinationAddImage(out,ctx.makeImage()!,nil);precondition(CGImageDestinationFinalize(out))
    }
}
